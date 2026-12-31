/**
 * The state of the guest questionnaire flow: the current step, the answers, the
 * contact data, the draft in this tab and the one request that sends it all.
 * Steps 0..n-1 are the questionnaires, step n is the contact step.
 */
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { invalidateAll } from '$app/navigation';
import * as m from '$lib/paraglide/messages.js';
import { eventpublicguestquestionnaireSubmitGuestQuestionnaires } from '$lib/api/client';
import type { QuestionnaireSchema } from '$lib/api/generated/types.gen';
import { GuestIdentity, guestIdentityError } from '$lib/components/tickets/guest-identity.svelte';
import {
	extractApiErrorDetail,
	isGuestActionError,
	isGuestQuestionnaireError
} from '$lib/utils/api-error-detail';
import {
	GUEST_DRAFT_MAX_AGE_MS,
	clearGuestDraft,
	readGuestDraft,
	writeGuestDraft,
	type GuestDraft
} from '$lib/utils/guest-questionnaire-draft';
import {
	QuestionnaireAnswers,
	type QuestionnaireAnswersSnapshot
} from '../questionnaire-answers.svelte';

const SAVE_DELAY_MS = 500;

export interface GuestFlowEvent {
	id: string;
	name: string;
	slug: string;
	requires_ticket?: boolean;
	require_ticket_names?: boolean;
	organization: { slug: string };
}

export interface GuestFlowOptions {
	event: GuestFlowEvent;
	questionnaires: QuestionnaireSchema[];
	eventToken: string | null;
	/** A getter: a reload of the page data can bring the key later. */
	turnstileSiteKey: () => string | null;
}

export type ContactField = 'email' | 'firstName' | 'lastName';
export type SendOutcome = 'sent' | 'closed' | 'moved' | 'failed' | 'ignored';
export type SendProblem = { kind: 'accountExists' } | { kind: 'message'; text: string };

function hasContent(snapshot: QuestionnaireAnswersSnapshot): boolean {
	return (
		Object.keys(snapshot.multipleChoice).length > 0 || Object.keys(snapshot.freeText).length > 0
	);
}

export class GuestFlow {
	readonly event: GuestFlowEvent;
	readonly questionnaires: readonly QuestionnaireSchema[];
	readonly identity = new GuestIdentity();
	readonly skipped = new SvelteSet<string>();
	readonly #answers: ReadonlyMap<string, QuestionnaireAnswers>;
	readonly #eventToken: string | null;
	readonly #siteKey: () => string | null;
	#timer: ReturnType<typeof setTimeout> | null = null;
	/** Kept here too: the stored draft expires, and a page can stay open longer. */
	#firstSavedAt: number | null = null;

	step = $state(0);
	ready = $state(false);
	restored = $state(false);
	contactReloaded = $state(false);
	contactAttempted = $state(false);
	turnstileToken = $state('');
	sending = $state(false);
	/** The address of the sent request; set once, after which nothing is saved. */
	sentTo = $state<string | null>(null);
	notice = $state<'closed' | 'deadline' | null>(null);
	/** A refusal of one questionnaire, shown on its step. */
	refusal = $state<string | null>(null);
	problem = $state<SendProblem | null>(null);

	constructor(options: GuestFlowOptions) {
		this.event = options.event;
		this.questionnaires = options.questionnaires;
		this.#eventToken = options.eventToken;
		this.#siteKey = options.turnstileSiteKey;
		this.#answers = new SvelteMap(
			options.questionnaires.map((q) => [q.id, new QuestionnaireAnswers(q)])
		);
	}

	get total(): number {
		return this.questionnaires.length;
	}

	get questionnaire(): QuestionnaireSchema | null {
		return this.questionnaires[this.step] ?? null;
	}

	get requireNames(): boolean {
		return !this.event.requires_ticket || !!this.event.require_ticket_names;
	}

	get allSkipped(): boolean {
		return this.included.length === 0;
	}

	get included(): QuestionnaireSchema[] {
		return this.questionnaires.filter((q) => !this.skipped.has(q.id));
	}

	/** The first contact field that is wrong, once a send was tried. */
	get invalidField(): ContactField | null {
		if (!this.contactAttempted) return null;
		const error = guestIdentityError(this.identity, this.requireNames);
		if (error === 'email') return 'email';
		if (error === 'names') return this.identity.firstName.trim() ? 'lastName' : 'firstName';
		return null;
	}

	answers(id: string): QuestionnaireAnswers {
		const answers = this.#answers.get(id);
		if (!answers) throw new Error(`Unknown questionnaire ${id}`);
		return answers;
	}

	/** What the draft holds now. Null when there is nothing to keep. */
	readonly draft: GuestDraft | null = $derived.by(() => {
		const answers: Record<string, QuestionnaireAnswersSnapshot> = {};
		for (const questionnaire of this.questionnaires) {
			const snapshot = this.answers(questionnaire.id).snapshot();
			if (hasContent(snapshot)) answers[questionnaire.id] = snapshot;
		}
		const skipped = [...this.skipped];
		if (this.step === 0 && skipped.length === 0 && Object.keys(answers).length === 0) return null;
		return { step: this.step, skipped, answers };
	});

	/**
	 * The page to come back to after a login: one whose questionnaire has typed
	 * answers, because the signed-in page fills in only its own.
	 */
	returnTo(url: Pick<URL, 'pathname' | 'search'>): Pick<URL, 'pathname' | 'search'> {
		const typed = this.included.filter((q) => hasContent(this.answers(q.id).snapshot()));
		const current = url.pathname.split('/').pop();
		const target = typed.find((q) => q.id === current) ?? typed[0];
		if (!target) return { pathname: url.pathname, search: url.search };
		return { pathname: url.pathname.replace(/[^/]+$/, target.id), search: url.search };
	}

	/** In the browser only, after the first render: the server does not know the draft. */
	restore(): void {
		const stored = readGuestDraft(this.event.id);
		if (stored) {
			this.#firstSavedAt = stored.savedAt;
			for (const { id } of this.questionnaires) this.answers(id).restore(stored.answers[id]);
			if (this.total > 1) {
				for (const { id } of this.questionnaires) {
					if (stored.skipped.includes(id)) this.skipped.add(id);
				}
			}
			// The questions can have changed: do not jump over a missing answer.
			const missing = this.questionnaires.findIndex(
				(q) => !this.skipped.has(q.id) && !this.answers(q.id).allRequiredAnswered
			);
			this.step = Math.min(stored.step, missing === -1 ? this.total : missing);
			this.restored =
				this.skipped.size > 0 || this.questionnaires.some((q) => this.answers(q.id).hasAnswers);
			this.contactReloaded = this.step === this.total;
		}
		this.ready = true;
	}

	goTo(step: number): void {
		this.step = Math.max(0, Math.min(step, this.total));
		this.contactReloaded = false;
		this.contactAttempted = false;
		// A new widget gives a new token; the old one must not count.
		this.turnstileToken = '';
		this.refusal = null;
		this.problem = null;
		this.flush();
	}

	setSkipped(id: string, skip: boolean): void {
		if (skip) this.skipped.add(id);
		else this.skipped.delete(id);
	}

	discard(): void {
		this.#clearAnswers();
		this.skipped.clear();
		this.restored = false;
		this.#firstSavedAt = null;
		this.#cancelSave();
		clearGuestDraft(this.event.id);
		this.goTo(0);
	}

	scheduleSave(): void {
		if (this.#timer !== null || this.sentTo !== null) return;
		this.#timer = setTimeout(() => this.flush(), SAVE_DELAY_MS);
	}

	/** Save now. Does nothing before the restore and after a successful send. */
	flush(): void {
		this.#cancelSave();
		if (!this.ready || this.sentTo !== null) return;
		if (!this.draft) {
			// Nothing is left of the old answers, so the next ones start a new period.
			this.#firstSavedAt = null;
			clearGuestDraft(this.event.id);
			return;
		}
		if (this.#firstSavedAt !== null && Date.now() - this.#firstSavedAt > GUEST_DRAFT_MAX_AGE_MS) {
			clearGuestDraft(this.event.id);
			return;
		}
		this.#firstSavedAt ??= Date.now();
		writeGuestDraft(this.event.id, this.draft, this.#firstSavedAt);
	}

	async send(): Promise<SendOutcome> {
		if (this.sending || this.allSkipped) return 'ignored';
		this.contactAttempted = true;
		if (this.invalidField) return 'ignored';
		const siteKey = this.#siteKey();
		if (siteKey && !this.turnstileToken) return 'ignored';

		this.sending = true;
		this.problem = null;
		const email = this.identity.email;
		const pronouns = this.identity.pronouns.trim();
		try {
			const result = await eventpublicguestquestionnaireSubmitGuestQuestionnaires({
				path: { event_id: this.event.id },
				...(this.#eventToken ? { headers: { 'X-Event-Token': this.#eventToken } } : {}),
				body: {
					email,
					...(this.requireNames
						? {
								first_name: this.identity.firstName.trim(),
								last_name: this.identity.lastName.trim()
							}
						: {}),
					...(pronouns ? { pronouns } : {}),
					...(siteKey ? { turnstile_token: this.turnstileToken } : {}),
					submissions: this.included.map((q) => {
						const { multiple_choice_answers, free_text_answers } = this.answers(
							q.id
						).buildAnswers();
						return { questionnaire_id: q.id, multiple_choice_answers, free_text_answers };
					})
				}
			});
			if (result.error) return this.#refuse(result.error, result.response?.status, siteKey);
		} catch {
			return this.#fail(m['guestQuestionnaire.sendFailed']());
		} finally {
			this.sending = false;
		}

		this.sentTo = email;
		this.#cancelSave();
		clearGuestDraft(this.event.id);
		this.#clearAnswers();
		this.identity.clear();
		return 'sent';
	}

	#refuse(error: unknown, status: number | undefined, siteKey: string | null): SendOutcome {
		if (isGuestQuestionnaireError(error)) {
			if (error.code === 'guest_questionnaires_closed') return this.#close('closed');
			if (error.code === 'guest_questionnaires_deadline_passed') return this.#close('deadline');
			const step = this.questionnaires.findIndex((q) => q.id === error.questionnaire_id);
			if (error.code === 'guest_questionnaire_refused' && step !== -1) {
				this.goTo(step);
				this.refusal = error.detail;
				return 'moved';
			}
		}
		if (isGuestActionError(error) && error.code === 'guest_account_exists') {
			this.problem = { kind: 'accountExists' };
			return 'failed';
		}
		if (status === 429) return this.#fail(m['guestQuestionnaire.tooManyRequests']());
		// The site key could not be read at load time but the server checks it:
		// load again so that the retry has the widget, as the RSVP dialog does.
		if (status === 400 && !siteKey) void invalidateAll();
		return this.#fail(extractApiErrorDetail(error) ?? m['guestQuestionnaire.sendFailed']());
	}

	#close(state: 'closed' | 'deadline'): SendOutcome {
		this.flush();
		this.notice = state;
		return 'closed';
	}

	#fail(text: string): SendOutcome {
		this.problem = { kind: 'message', text };
		return 'failed';
	}

	#clearAnswers(): void {
		for (const answers of this.#answers.values()) {
			answers.restore({ multipleChoice: {}, freeText: {} });
		}
	}

	#cancelSave(): void {
		if (this.#timer !== null) clearTimeout(this.#timer);
		this.#timer = null;
	}
}
