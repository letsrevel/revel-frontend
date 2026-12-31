import { resolve } from '$app/paths';
import type { ResolvedPathname } from '$app/types';
import * as m from '$lib/paraglide/messages.js';

/** `label` is the name of a setting or a state, shown in bold before the text. */
export interface GuideItem {
	label?: string;
	text: string;
}

export interface GuideGroup {
	/** Without a title, the items follow the lead of the section. */
	title?: string;
	lead?: string;
	items: GuideItem[];
	/** Paragraphs after the list, for text that is not part of the enumeration. */
	outro?: string[];
}

export interface GuideSection {
	/** Anchor. The links from the forms point at it: keep it stable. */
	id: string;
	title: string;
	lead: string;
	groups: GuideGroup[];
	/** Labels of the screens that lead to the setting, in the order of the clicks. */
	path: string[];
	/** The page to open, or null when the viewer may not open it. */
	href: ResolvedPathname | null;
	/** Name of the page that `href` opens. */
	page: string;
	/** Shown in place of the link when `href` is null. */
	needs: string;
}

export interface GuideViewer {
	slug: string;
	isOwner: boolean;
	canManageMembers: boolean;
}

/**
 * The rules come from `src/events/access_rules.md` of the backend: change the two together.
 * Names of settings are the messages of the screens themselves, so that they cannot differ.
 */
export function buildAccessGuide({ slug, isOwner, canManageMembers }: GuideViewer): GuideSection[] {
	const visibility = m['SFwESEssentialsStep.visibilityHeading']();
	const eventType = m['SFwESEssentialsStep.eventTypeHeading']();
	const isPublic = m['SFwESEssentialsStep.public']();
	const unlisted = m['SFwESEssentialsStep.unlisted']();
	const invitationOnly = m['SFwESEssentialsStep.private']();
	const membersOnly = m['SFwESEssentialsStep.membersOnly']();
	const waiveMembership = m['eventInvitationsAdmin.waiveMembership']();

	const events = m['orgAdmin.nav.events']();
	const members = m['orgAdmin.nav.members']();
	const questionnaires = m['orgAdmin.nav.questionnaires']();
	const blacklist = m['orgAdmin.dashboard.quickActions.blacklist.title']();
	const eventSeries = m['orgAdmin.nav.eventSeries']();
	const integrations = m['orgAdmin.nav.integrations']();
	const event = [events, m['accessGuide.yourEvent']()];

	const eventsPage = {
		page: events,
		href: resolve('/(auth)/org/[slug]/admin/events', { slug }),
		needs: ''
	};
	const needsMembers = m['verein.guide.needs.manageMembers']();

	return [
		{
			id: 'visibility-and-type',
			title: m['accessGuide.access.title'](),
			lead: m['accessGuide.access.lead']({ visibility, eventType }),
			groups: [
				{
					title: m['accessGuide.access.seeTitle']({ visibility }),
					items: [
						{ label: isPublic, text: m['accessGuide.access.seePublic']() },
						{ label: unlisted, text: m['accessGuide.access.seeUnlisted']() },
						{ label: membersOnly, text: m['accessGuide.access.seeMembers']() },
						{ label: invitationOnly, text: m['accessGuide.access.seeInvited']() },
						{
							label: m['SFwESEssentialsStep.staffOnly'](),
							text: m['accessGuide.access.seeStaff']()
						},
						{ text: m['accessGuide.access.seeAlways']() },
						{ text: m['accessGuide.access.seeDraft']() }
					]
				},
				{
					title: m['accessGuide.access.joinTitle']({ eventType }),
					items: [
						{ label: isPublic, text: m['accessGuide.access.joinPublic']() },
						{ label: invitationOnly, text: m['accessGuide.access.joinInvited']() },
						{
							label: membersOnly,
							text: m['accessGuide.access.joinMembers']({ waiveMembership })
						},
						{ text: m['accessGuide.access.joinStaff']() },
						{
							text: m['accessGuide.access.joinProfile']({
								fullProfile: m['detailsStep.requireFullProfile']()
							})
						},
						{ text: m['accessGuide.access.joinTicket']() }
					]
				}
			],
			path: [...event, m['eventEditor.sectionAccess']()],
			...eventsPage
		},
		{
			id: 'invitations',
			title: m['accessGuide.invitations.title'](),
			lead: m['accessGuide.invitations.lead'](),
			groups: [
				{
					title: m['accessGuide.invitations.optionsTitle'](),
					items: [
						{
							label: m['eventInvitationsAdmin.waiveQuestionnaire'](),
							text: m['accessGuide.invitations.questionnaire']()
						},
						{ label: waiveMembership, text: m['accessGuide.invitations.membership']() },
						{
							label: m['eventInvitationsAdmin.waiveDeadline'](),
							text: m['accessGuide.invitations.rsvpDeadline']()
						},
						{
							label: m['eventTokenModal.waiveApplyDeadline'](),
							text: m['accessGuide.invitations.applyDeadline']()
						},
						{
							label: m['eventInvitationsAdmin.waivePurchase'](),
							text: m['accessGuide.invitations.freeTicket']()
						},
						{
							label: m['eventInvitationsAdmin.overrideMaxAttendees'](),
							text: m['accessGuide.invitations.capacity']()
						}
					]
				},
				{
					title: m['accessGuide.invitations.requestsTitle'](),
					items: [
						{
							text: m['accessGuide.invitations.requests']({
								acceptRequests: m['detailsStep.acceptInvitationRequests']()
							})
						},
						{ text: m['accessGuide.invitations.links']() }
					]
				}
			],
			path: [...event, m['eventInvitationsAdmin.pageTitle']()],
			...eventsPage
		},
		{
			id: 'members',
			title: m['accessGuide.members.title'](),
			lead: m['accessGuide.members.lead']({ waiveMembership }),
			groups: [
				{
					items: [
						{ text: m['accessGuide.members.inactive']() },
						{ text: m['accessGuide.members.day']() },
						{ text: m['accessGuide.members.ending']() },
						{ text: m['accessGuide.members.tiers']() },
						{ text: m['accessGuide.members.invited']() },
						{ text: m['accessGuide.members.register']() }
					]
				}
			],
			path: [members],
			page: members,
			href: canManageMembers ? resolve('/(auth)/org/[slug]/admin/members', { slug }) : null,
			needs: needsMembers
		},
		{
			id: 'questionnaires',
			title: m['accessGuide.questionnaires.title'](),
			lead: m['accessGuide.questionnaires.lead'](),
			groups: [
				{
					items: [
						{
							text: m['accessGuide.questionnaires.retry']({
								cooldown: m['questionnaireEditPage.advanced.retakeCooldownLabel']()
							})
						},
						{
							text: m['accessGuide.questionnaires.noAttempts']({
								perEvent: m['questionnaireEditPage.perEventLabel']()
							})
						},
						{
							text: m['accessGuide.questionnaires.members']({
								membersExempt: m['questionnaireEditPage.membersExemptLabel']()
							})
						},
						{ text: m['accessGuide.questionnaires.staff']() },
						{
							text: m['accessGuide.questionnaires.guests']({
								setting: m['guestQuestionnaire.settingLabel']()
							})
						}
					]
				}
			],
			path: [questionnaires],
			page: questionnaires,
			href: resolve('/(auth)/org/[slug]/admin/questionnaires', { slug }),
			needs: ''
		},
		{
			id: 'bans',
			title: m['accessGuide.bans.title'](),
			lead: m['accessGuide.bans.lead']({ banned: m['memberStatus.banned']() }),
			groups: [
				{
					items: [
						{ text: m['accessGuide.bans.blocked']() },
						{ text: m['accessGuide.bans.newBan']() },
						{ text: m['accessGuide.bans.payment']() },
						{ text: m['accessGuide.bans.staffCan']() },
						{ text: m['accessGuide.bans.staffRole']() }
					]
				},
				{
					title: m['accessGuide.bans.nameTitle'](),
					items: [
						{ text: m['accessGuide.bans.nameSimilar']() },
						{ text: m['accessGuide.bans.nameExempt']() },
						{ text: m['accessGuide.bans.nameInvitation']() },
						{ text: m['accessGuide.bans.nameRegister']() },
						{ text: m['accessGuide.bans.nameRequest']() }
					]
				}
			],
			path: [blacklist],
			page: blacklist,
			href: canManageMembers ? resolve('/(auth)/org/[slug]/admin/blacklist', { slug }) : null,
			needs: needsMembers
		},
		{
			id: 'full-events',
			title: m['accessGuide.full.title'](),
			lead: m['accessGuide.full.lead'](),
			groups: [
				{
					items: [
						{
							text: m['accessGuide.full.withWindow']({
								window: m['waitlistSettings.timeWindow.label']()
							})
						},
						{ text: m['accessGuide.full.withoutWindow']() },
						{ text: m['accessGuide.full.passesOver']() },
						{ text: m['accessGuide.full.changeToNo']() }
					]
				},
				{
					title: m['accessGuide.full.offersTitle'](),
					items: [
						{ text: m['accessGuide.full.order']() },
						{
							text: m['accessGuide.full.lottery']({
								batchSize: m['waitlistSettings.batchSize.label'](),
								lottery: m['waitlistSettings.lotteryMode.label']()
							})
						},
						{
							text: m['accessGuide.full.cutoff']({
								cutoff: m['waitlistSettings.cutoffDate.label']()
							})
						},
						{ text: m['accessGuide.full.takeBack']() },
						{ text: m['accessGuide.full.lowered']() }
					]
				},
				{
					title: m['accessGuide.full.staffTitle'](),
					items: [
						{ text: m['accessGuide.full.staffSelf']() },
						{ text: m['accessGuide.full.staffBoxOffice']() },
						{ text: m['accessGuide.full.staffRecord']() }
					]
				}
			],
			path: [...event, m['eventEditor.sectionAttendance'](), m['waitlistSettings.openButton']()],
			...eventsPage
		},
		{
			id: 'stopped-events',
			title: m['accessGuide.stopped.title'](),
			lead: m['accessGuide.stopped.lead'](),
			groups: [
				{
					items: [
						{
							label: m['accessGuide.stopped.draftLabel'](),
							text: m['accessGuide.stopped.draft']()
						},
						{
							label: m['accessGuide.stopped.closedLabel'](),
							text: m['accessGuide.stopped.closed']()
						},
						{
							label: m['accessGuide.stopped.cancelledLabel'](),
							text: m['accessGuide.stopped.cancelled']()
						},
						{
							label: m['accessGuide.stopped.finishedLabel'](),
							text: m['accessGuide.stopped.finished']()
						}
					],
					outro: [m['accessGuide.stopped.staff'](), m['accessGuide.stopped.offers']()]
				}
			],
			path: event,
			...eventsPage
		},
		{
			id: 'series-passes',
			title: m['accessGuide.passes.title'](),
			lead: m['accessGuide.passes.lead'](),
			groups: [
				{
					items: [
						{ text: m['accessGuide.passes.covers']() },
						{ text: m['accessGuide.passes.questionnaires']() },
						{ text: m['accessGuide.passes.addEvent']() },
						{ text: m['accessGuide.passes.holders']() },
						{ text: m['accessGuide.passes.limit']() }
					]
				}
			],
			path: [eventSeries],
			page: eventSeries,
			href: resolve('/(auth)/org/[slug]/admin/event-series', { slug }),
			needs: ''
		},
		{
			id: 'other-ways-in',
			title: m['accessGuide.other.title'](),
			lead: m['accessGuide.other.lead'](),
			groups: [
				{
					title: m['accessGuide.other.platformTitle'](),
					lead: m['accessGuide.other.platformLead'](),
					items: [
						{ text: m['accessGuide.other.platformType']({ eventType, public: isPublic }) },
						{
							text: m['accessGuide.other.platformVisibility']({
								visibility,
								public: isPublic,
								unlisted
							})
						},
						{ text: m['accessGuide.other.platformOpen']() },
						{ text: m['accessGuide.other.platformQuestionnaire']() }
					],
					outro: [
						m['accessGuide.other.platformStop'](),
						m['accessGuide.other.platformDraft'](),
						m['accessGuide.other.platformImport']()
					]
				}
			],
			path: [integrations],
			page: integrations,
			href: isOwner ? resolve('/(auth)/org/[slug]/admin/integrations', { slug }) : null,
			needs: m['accessGuide.needsOwner']()
		}
	];
}
