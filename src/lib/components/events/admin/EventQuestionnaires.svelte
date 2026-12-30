<script lang="ts">
	import ConfirmDialog from '$lib/components/common/ConfirmDialog.svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import * as Tooltip from '$lib/components/ui/tooltip';
	import { Plus, X, FileText, AlertTriangle, ExternalLink } from '@lucide/svelte';
	import type { OrganizationQuestionnaireInListSchema } from '$lib/api/generated';
	import { questionnaireUnassignEvent } from '$lib/api/generated/sdk.gen';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';

	interface Props {
		eventId: string | null;
		assignedQuestionnaires: OrganizationQuestionnaireInListSchema[];
		organizationId: string;
		/** Links each name to its questionnaire admin page (#1406); plain text without it. */
		organizationSlug?: string;
		accessToken: string;
		onAssignClick: () => void;
	}

	const {
		eventId,
		assignedQuestionnaires,
		organizationId: _organizationId,
		organizationSlug,
		accessToken,
		onAssignClick
	}: Props = $props();

	let unassigning = $state<string | null>(null);

	// Unassign a questionnaire from this event
	let pendingUnassign = $state<{ id: string; name: string } | null>(null);

	function requestUnassign(questionnaireId: string, questionnaireName: string) {
		if (!eventId) return;
		pendingUnassign = { id: questionnaireId, name: questionnaireName };
	}

	async function unassignQuestionnaire(questionnaireId: string) {
		if (!eventId) return;

		pendingUnassign = null;
		unassigning = questionnaireId;

		try {
			const response = await questionnaireUnassignEvent({
				path: {
					org_questionnaire_id: questionnaireId,
					event_id: eventId
				},
				headers: { Authorization: `Bearer ${accessToken}` }
			});

			if (response.error) {
				throw new Error('Failed to unassign questionnaire');
			}

			await invalidateAll();
		} catch (err) {
			console.error('Failed to unassign questionnaire:', err);
			alert(m['eventQuestionnaires.error_failedToUnassign']());
		} finally {
			unassigning = null;
		}
	}

	// Type and status labels
	const typeLabels: Record<string, () => string> = {
		admission: () => m['eventQuestionnaires.type_admission'](),
		membership: () => m['eventQuestionnaires.type_membership'](),
		feedback: () => m['eventQuestionnaires.type_feedback'](),
		generic: () => m['eventQuestionnaires.type_generic']()
	};

	// Status styling — token-backed tone classes (bg-{tone}/10 text-{tone}
	// pairs mirror common/ToneTile's audited recipe; info/success are legible
	// as text in both modes, so no foreground/dark split needed there).
	const statusStyles: Record<string, { bg: string; text: string; label: () => string }> = {
		draft: {
			bg: 'bg-muted',
			text: 'text-muted-foreground',
			label: () => m['eventQuestionnaires.status_draft']()
		},
		ready: {
			bg: 'bg-info/10',
			text: 'text-info',
			label: () => m['eventQuestionnaires.status_ready']()
		},
		published: {
			bg: 'bg-success/10',
			text: 'text-success',
			label: () => m['eventQuestionnaires.status_published']()
		}
	};

	// Check if any questionnaire is not published
	const hasUnpublishedQuestionnaires = $derived(
		assignedQuestionnaires.some((q) => q.questionnaire.status !== 'published')
	);
</script>

<div class="space-y-4">
	<!-- Header with Add Button -->
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div class="min-w-0 flex-1 basis-48">
			<h3 class="text-sm font-medium">{m['eventQuestionnaires.requiredQuestionnaires']()}</h3>
			<p class="mt-1 text-xs text-muted-foreground">
				{m['eventQuestionnaires.description']()}
			</p>
		</div>
		<Button onclick={onAssignClick} variant="outline" size="sm" class="gap-2">
			<Plus class="h-4 w-4" />
			{m['eventQuestionnaires.assignQuestionnaires']()}
		</Button>
	</div>

	<!-- Warning if any questionnaire is not published -->
	{#if hasUnpublishedQuestionnaires}
		<div class="flex items-start gap-3 rounded-lg border border-highlight bg-highlight/10 p-3">
			<AlertTriangle
				class="h-5 w-5 flex-shrink-0 text-highlight-foreground dark:text-highlight"
				aria-hidden="true"
			/>
			<p class="text-sm text-foreground">
				{m['eventQuestionnaires.unpublishedWarning']()}
			</p>
		</div>
	{/if}

	<!-- List of Assigned Questionnaires -->
	{#if assignedQuestionnaires.length === 0}
		<div class="rounded-lg border border-dashed p-8 text-center">
			<FileText class="mx-auto mb-2 h-8 w-8 text-muted-foreground" aria-hidden="true" />
			<p class="text-sm font-medium">{m['eventQuestionnaires.noQuestionnairesAssigned']()}</p>
			<p class="mt-1 text-xs text-muted-foreground">
				{m['eventQuestionnaires.noQuestionnairesHint']()}
			</p>
		</div>
	{:else}
		<div class="space-y-2">
			{#each assignedQuestionnaires as questionnaire (questionnaire.id)}
				{@const status = questionnaire.questionnaire.status}
				{@const style = statusStyles[status] || statusStyles.draft}
				{@const isNotPublished = status !== 'published'}
				<div
					class="flex items-center justify-between rounded-lg border p-3 {isNotPublished
						? 'border-highlight/50'
						: ''}"
				>
					<div class="min-w-0 flex-1">
						<div class="flex flex-wrap items-center gap-2">
							{#if isNotPublished}
								<Tooltip.Provider>
									<Tooltip.Root>
										<Tooltip.Trigger>
											<AlertTriangle
												class="h-4 w-4 text-highlight-foreground dark:text-highlight"
												aria-label={m['eventQuestionnaires.notEnforcedTooltip']()}
											/>
										</Tooltip.Trigger>
										<Tooltip.Content>
											<p>{m['eventQuestionnaires.notEnforcedTooltip']()}</p>
										</Tooltip.Content>
									</Tooltip.Root>
								</Tooltip.Provider>
							{/if}
							{#if organizationSlug}
								<!-- Opens in a new tab so unsaved editor changes survive (#1406). -->
								<a
									href={resolve('/(auth)/org/[slug]/admin/questionnaires/[id]', {
										slug: organizationSlug,
										id: questionnaire.id
									})}
									target="_blank"
									rel="noopener"
									class="inline-flex min-h-[44px] items-center gap-1 font-medium underline underline-offset-2 hover:text-primary focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
								>
									{questionnaire.questionnaire.name}
									<ExternalLink class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
									<span class="sr-only">{m['eventQuestionnaires.opensInNewTab']()}</span>
								</a>
							{:else}
								<p class="font-medium">{questionnaire.questionnaire.name}</p>
							{/if}
							<Badge variant="outline" class="text-xs">
								{typeLabels[questionnaire.questionnaire_type]?.() ||
									questionnaire.questionnaire_type}
							</Badge>
							<Badge class="{style.bg} {style.text} text-xs">
								{style.label()}
							</Badge>
						</div>
					</div>
					<Button
						variant="ghost"
						size="sm"
						onclick={() => requestUnassign(questionnaire.id, questionnaire.questionnaire.name)}
						disabled={unassigning === questionnaire.id}
						class="h-8 w-8 p-0 text-destructive hover:bg-destructive/10"
						aria-label={m['eventQuestionnaires.removeAriaLabel']({
							name: questionnaire.questionnaire.name
						})}
					>
						<X class="h-4 w-4" />
					</Button>
				</div>
			{/each}
		</div>
	{/if}
</div>

<ConfirmDialog
	isOpen={pendingUnassign !== null}
	title={m['confirmDialog.title']()}
	message={pendingUnassign
		? m['eventQuestionnaires.confirmUnassign']({ name: pendingUnassign.name })
		: ''}
	confirmText={m['confirmDialog.remove']()}
	variant="danger"
	onConfirm={() => pendingUnassign && unassignQuestionnaire(pendingUnassign.id)}
	onCancel={() => (pendingUnassign = null)}
/>
