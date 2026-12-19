<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import type { RefundPolicy, RefundPolicyTier } from '$lib/api/generated/types.gen';
	import { DurationInput } from '$lib/components/forms';
	import { formatDurationMinutes } from '$lib/utils/duration';
	import { bracketMinutes } from '$lib/utils/refund-minutes';
	import { Label } from '$lib/components/ui/label';
	import { Input } from '$lib/components/ui/input';
	import { Button } from '$lib/components/ui/button';
	import { Trash2, Plus, Undo2, Receipt } from '@lucide/svelte';

	interface Props {
		/** Optional initial policy (when editing). null = no brackets yet. */
		value: RefundPolicy | null | undefined;
		disabled?: boolean;
		currencySymbol?: string;
		/** Emits the current draft policy on every change. Even invalid drafts emit so
		 *  the parent stays in sync; parent gates on `onValidityChange` for save. */
		onChange: (next: RefundPolicy | null) => void;
		/** Emits whenever client-side validation flips. Empty (no brackets) counts as valid
		 *  — backend defaults to 100% in that case. */
		onValidityChange?: (valid: boolean) => void;
	}

	const {
		value,
		disabled = false,
		currencySymbol = '',
		onChange,
		onValidityChange
	}: Props = $props();

	// Internal editable form state. Keep numbers as strings so we don't fight
	// HTML number inputs and so empty fields are well-defined.
	type BracketDraft = {
		/** Identity for the `{#each}` key. Rows carry editing state the user can see
		 *  — a held unit, a half-typed amount — so keying by index would hand one
		 *  bracket's in-progress edit to whichever bracket shifted into its slot. */
		id: string;
		minutesBeforeEvent: string;
		refundPercentage: string;
	};

	let nextBracketId = 0;
	const bracketId = (): string => `bracket-${nextBracketId++}`;

	function bracketsFrom(p: RefundPolicy | null | undefined): BracketDraft[] {
		if (!p?.tiers || p.tiers.length === 0) return [];
		return p.tiers.map((t) => ({
			id: bracketId(),
			minutesBeforeEvent: String(bracketMinutes(t)),
			refundPercentage: String(t.refund_percentage ?? 0)
		}));
	}

	let brackets = $state<BracketDraft[]>(bracketsFrom(value));
	let flatFee = $state<string>(value?.flat_fee !== undefined ? String(value.flat_fee) : '');

	function normalizeDecimalInput(v: string): string {
		let normalized = v.replace(/,/g, '.');
		normalized = normalized.replace(/[^\d.]/g, '');
		const firstDot = normalized.indexOf('.');
		if (firstDot !== -1) {
			normalized =
				normalized.slice(0, firstDot + 1) + normalized.slice(firstDot + 1).replace(/\./g, '');
		}
		return normalized;
	}

	/**
	 * Pick a strictly-smaller default for the new bracket's minutes_before_event.
	 * Backend rule: brackets must be sorted by strictly-descending minutes, so the
	 * new bracket needs minutes < last.minutes. We can't add anything below 0.
	 *
	 * Halving prefers whole days while there are >=2 days of headroom, then whole
	 * hours down to 2 hours, so the DurationInput picker keeps a clean unit. Below
	 * that it halves in minutes (landing in hour 0). The next default must also
	 * land in a smaller hour than the last one (see the same-hour rule below).
	 */
	function nextBracketDefaults(last: BracketDraft | undefined): BracketDraft | null {
		if (!last) {
			// Starting fresh: 3-day refund window with full refund. Multi-day so the
			// picker renders as days and the next halving stays in days for one more step.
			return { id: bracketId(), minutesBeforeEvent: '4320', refundPercentage: '100' };
		}
		const lastMinutes = Number(last.minutesBeforeEvent);
		if (!Number.isFinite(lastMinutes) || lastMinutes <= 0) {
			// No room below — caller should disable the button before reaching here.
			return null;
		}
		let nextMinutes: number;
		if (lastMinutes >= 2880) {
			nextMinutes = Math.floor(lastMinutes / 1440 / 2) * 1440;
		} else if (lastMinutes >= 120) {
			nextMinutes = Math.floor(lastMinutes / 60 / 2) * 60;
		} else if (lastMinutes >= 60) {
			nextMinutes = Math.floor(lastMinutes / 2);
		} else {
			// Transitional: the backend rejects two brackets in the same hour, so no
			// free hour is left below the last hour. revel-backend#1948 lifts the rule.
			return null;
		}
		const lastPct = Number(last.refundPercentage);
		const nextPct = Math.max(0, Math.floor((Number.isFinite(lastPct) ? lastPct : 0) / 2));
		return {
			id: bracketId(),
			minutesBeforeEvent: String(nextMinutes),
			refundPercentage: String(nextPct)
		};
	}

	const canAddBracket = $derived.by(() => {
		if (brackets.length === 0) return true;
		return nextBracketDefaults(brackets[brackets.length - 1]) !== null;
	});

	function addBracket(): void {
		if (disabled) return;
		const next = nextBracketDefaults(brackets[brackets.length - 1]);
		if (!next) return;
		brackets = [...brackets, next];
		emit();
	}

	function removeBracket(index: number): void {
		if (disabled) return;
		brackets = brackets.filter((_, i) => i !== index);
		emit();
	}

	function applyDefaultPolicy(): void {
		if (disabled) return;
		brackets = [{ id: bracketId(), minutesBeforeEvent: '0', refundPercentage: '100' }];
		flatFee = '';
		emit();
	}

	function emit(): void {
		if (brackets.length === 0) {
			onChange(null);
			return;
		}
		const tiers: RefundPolicyTier[] = brackets.map((b) => ({
			minutes_before_event: parseInt(b.minutesBeforeEvent || '0', 10) || 0,
			// Backend now expects refund_percentage as a string (Decimal-coerced).
			refund_percentage: b.refundPercentage === '' ? '0' : b.refundPercentage
		}));
		const fee = flatFee.trim();
		const policy: RefundPolicy = {
			tiers,
			...(fee ? { flat_fee: fee } : {})
		};
		onChange(policy);
	}

	function updateBracket<K extends keyof BracketDraft>(index: number, field: K, raw: string): void {
		const next = [...brackets];
		next[index] = { ...next[index], [field]: raw } as BracketDraft;
		brackets = next;
		emit();
	}

	// ---- Validation -----------------------------------------------------------
	type BracketError = { index: number; field: 'time' | 'pct'; message: string };

	// Only the first failing row is reported, as before.
	const validationErrors = $derived.by((): BracketError[] => {
		let prevMinutes = Infinity;
		let prevPct = Infinity;
		for (const [index, b] of brackets.entries()) {
			const minutes = Number(b.minutesBeforeEvent);
			const pct = Number(b.refundPercentage);
			if (!Number.isFinite(minutes) || minutes < 0) {
				return [{ index, field: 'time', message: m['refundPolicy.validation.hoursMin']() }];
			}
			if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
				return [{ index, field: 'pct', message: m['refundPolicy.validation.percentageRange']() }];
			}
			if (minutes >= prevMinutes) {
				return [
					{ index, field: 'time', message: m['refundPolicy.validation.hoursMustDecrease']() }
				];
			}
			// Transitional backend write rule: one bracket per whole hour.
			// revel-backend#1948 lifts it.
			if (Math.floor(minutes / 60) >= Math.floor(prevMinutes / 60)) {
				return [{ index, field: 'time', message: m['refundPolicy.validation.sameHour']() }];
			}
			if (pct > prevPct) {
				return [
					{ index, field: 'pct', message: m['refundPolicy.validation.percentageMustNotIncrease']() }
				];
			}
			prevMinutes = minutes;
			prevPct = pct;
		}
		return [];
	});

	const errorFor = (index: number, field: 'time' | 'pct'): string | undefined =>
		validationErrors.find((e) => e.index === index && e.field === field)?.message;

	// Mirror validity to the parent so it can disable Save while the policy is
	// invalid — submitting an invalid policy yields a 400 with no clear UI.
	$effect(() => {
		onValidityChange?.(validationErrors.length === 0);
	});
</script>

<div class="space-y-4">
	<!-- Header & explanation -->
	<div class="flex items-start gap-2 text-sm">
		<Receipt class="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
		<div class="space-y-1">
			<p class="font-medium">{m['refundPolicy.bracketsTitle']()}</p>
			<p class="text-xs text-muted-foreground">{m['refundPolicy.bracketsHelp']()}</p>
		</div>
	</div>

	{#if brackets.length === 0}
		<div
			class="rounded-md border border-dashed border-border bg-muted/30 p-3 text-sm text-muted-foreground"
		>
			<p>{m['refundPolicy.defaultPolicyHint']()}</p>
			<div class="mt-2 flex flex-wrap gap-2">
				<Button type="button" variant="secondary" size="sm" onclick={applyDefaultPolicy} {disabled}>
					<Undo2 class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
					{m['refundPolicy.fullRefundPreset']()}
				</Button>
				<Button type="button" variant="outline" size="sm" onclick={addBracket} {disabled}>
					<Plus class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
					{m['refundPolicy.addBracket']()}
				</Button>
			</div>
		</div>
	{:else}
		<div class="space-y-2">
			{#each brackets as bracket, i (bracket.id)}
				<div
					class="grid grid-cols-[1fr_1fr_auto] items-end gap-2 rounded-md border border-border bg-background p-3"
				>
					<div>
						<DurationInput
							id={`refund-time-${i}`}
							label={m['refundPolicy.bracketHoursLabel']()}
							storageUnit="minutes"
							defaultUnit="days"
							bind:value={
								() => {
									const n = Number(bracket.minutesBeforeEvent);
									return Number.isFinite(n) && bracket.minutesBeforeEvent !== '' ? n : 0;
								},
								(v) => updateBracket(i, 'minutesBeforeEvent', String(v ?? 0))
							}
							error={errorFor(i, 'time')}
							{disabled}
						/>
					</div>
					<div>
						<Label for={`refund-pct-${i}`} class="text-xs">
							{m['refundPolicy.bracketPercentageLabel']()}
						</Label>
						<div class="relative">
							<Input
								id={`refund-pct-${i}`}
								type="text"
								inputmode="decimal"
								value={bracket.refundPercentage}
								oninput={(e) =>
									updateBracket(
										i,
										'refundPercentage',
										normalizeDecimalInput((e.currentTarget as HTMLInputElement).value)
									)}
								{disabled}
								class="pr-8"
								aria-invalid={errorFor(i, 'pct') ? true : undefined}
								aria-describedby={errorFor(i, 'pct') ? `refund-pct-${i}-error` : undefined}
							/>
							<span
								class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground"
							>
								%
							</span>
						</div>
						{#if errorFor(i, 'pct')}
							<p id="refund-pct-{i}-error" class="text-xs text-destructive">{errorFor(i, 'pct')}</p>
						{/if}
					</div>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						aria-label={m['refundPolicy.removeBracket']()}
						onclick={() => removeBracket(i)}
						{disabled}
					>
						<Trash2 class="h-4 w-4 text-destructive" aria-hidden="true" />
					</Button>
				</div>
			{/each}
		</div>

		<Button
			type="button"
			variant="outline"
			size="sm"
			onclick={addBracket}
			disabled={disabled || !canAddBracket}
			title={!canAddBracket ? m['refundPolicy.addBracketDisabledHint']() : undefined}
		>
			<Plus class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
			{m['refundPolicy.addBracket']()}
		</Button>

		<!-- Flat fee -->
		<div>
			<Label for="refund-flat-fee">{m['refundPolicy.flatFeeLabel']()}</Label>
			<div class="relative">
				{#if currencySymbol}
					<span
						class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground"
					>
						{currencySymbol}
					</span>
				{/if}
				<Input
					id="refund-flat-fee"
					type="text"
					inputmode="decimal"
					value={flatFee}
					oninput={(e) => {
						flatFee = normalizeDecimalInput((e.currentTarget as HTMLInputElement).value);
						emit();
					}}
					placeholder={m['refundPolicy.flatFeePlaceholder']()}
					{disabled}
					class={currencySymbol ? 'pl-9' : ''}
				/>
			</div>
			<p class="mt-1 text-xs text-muted-foreground">{m['refundPolicy.flatFeeHelp']()}</p>
		</div>

		<!-- Live summary -->
		<ul
			class="space-y-1 rounded-md border border-border bg-muted/30 p-3 text-xs text-muted-foreground"
		>
			{#each brackets as b (b.id)}
				<li class="tabular-nums">
					{m['refundPolicy.bracketSummary']({
						duration: formatDurationMinutes(Number(b.minutesBeforeEvent) || 0),
						pct: b.refundPercentage || '0'
					})}
				</li>
			{/each}
		</ul>
	{/if}
</div>
