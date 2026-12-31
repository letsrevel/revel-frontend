import { API_URL, ApiError, fetchWithRetry } from './api';
import {
	TURNSTILE_TEST_TOKEN,
	getQuestionnaireId,
	type CreatedEvent,
	type ThrowawayUser
} from './factories';
import { extractLink, waitForEmail, type MailpitMessage } from './mailpit';

export function linkToken(link: string): string {
	const token = new URL(link).searchParams.get('token');
	if (!token) throw new Error(`Link has no token: ${link}`);
	return token;
}

/** An anonymous API call, for the arrange steps of a guest. */
export async function guestPost(path: string, body: Record<string, unknown>): Promise<void> {
	const response = await fetchWithRetry(`${API_URL}${path}`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	});
	if (!response.ok) {
		throw new ApiError(response.status, 'POST', path, await response.text());
	}
}

/**
 * A guest sends and confirms the answers to a questionnaire of
 * `attachAdmissionQuestionnaire`, through the API. Returns the email with the
 * confirmation link and the deletion link.
 */
export async function answerAsGuest(
	event: CreatedEvent,
	orgQuestionnaireId: string,
	owner: Pick<ThrowawayUser, 'email' | 'password'>,
	guest: { email: string; first_name: string; last_name: string }
): Promise<MailpitMessage> {
	const questionnaireId = await getQuestionnaireId(owner, orgQuestionnaireId);
	const form = await fetchWithRetry(
		`${API_URL}/api/events/${event.id}/questionnaire/${questionnaireId}`
	);
	const { free_text_questions: questions } = (await form.json()) as {
		free_text_questions: Array<{ id: string }>;
	};
	await guestPost(`/api/events/${event.id}/questionnaires/public`, {
		...guest,
		turnstile_token: TURNSTILE_TEST_TOKEN,
		submissions: [
			{
				questionnaire_id: questionnaireId,
				multiple_choice_answers: [],
				free_text_answers: questions.map(({ id }) => ({
					question_id: id,
					answer: 'I like the event.'
				}))
			}
		]
	});
	const message = await waitForEmail({ to: guest.email, subject: 'Send your answers for' });
	await guestPost('/api/guest-questionnaires/confirm', {
		token: linkToken(extractLink(message, /\/confirm-questionnaire\?token=/))
	});
	return message;
}
