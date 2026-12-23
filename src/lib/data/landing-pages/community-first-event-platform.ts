import type { LandingPageContent } from './types';

export const communityFirstEventPlatformEN: LandingPageContent = {
	slug: 'community-first-event-platform',
	locale: 'en',
	meta: {
		title: 'Community-First Event Platform, More Than Ticketing | Revel',
		description:
			'For groups that meet again and again. Organizations, memberships, recurring event series, potluck boards, polls and announcements. Free for free events, and open source.',
		keywords:
			'community event platform, meetup alternative, recurring events, membership management, potluck coordination, community building'
	},
	hero: {
		headline: 'Build a Community, Not Just a Guest List',
		subheadline:
			'Organizations, memberships, recurring events and potluck boards for groups whose people keep coming back.'
	},
	intro: {
		paragraphs: [
			"Most event tools treat every gathering as a one-off sale. Communities don't work like that. The same faces show up month after month, someone always brings the folding chairs, and the group chat is doing a job it was never meant to do.",
			'Revel gives your group a proper home. Create an organization, set up a recurring series, and let people follow you so they hear about the next event. Use a potluck board to sort out who brings what, a poll to settle the date, and announcements by email, in the app or on Telegram.',
			"Book clubs, running groups, makerspaces, supper clubs, queer collectives: if your people keep coming back, Revel was built for you. And it's free for free events."
		]
	},
	features: [
		{
			icon: 'users',
			title: 'Organizations and Roles',
			description:
				'A home for your group, with staff roles and detailed permissions, so the right people can edit events, check guests in or send announcements.'
		},
		{
			icon: 'clipboard',
			title: 'Potluck Boards',
			description:
				"Suggest what's needed, let guests claim items, and see at a glance whether anyone is bringing plates. Food, drinks, supplies or an extra pair of hands."
		},
		{
			icon: 'globe',
			title: 'Recurring Series',
			description:
				'Set up a weekly or monthly event once and Revel creates the dates. People can follow a series to hear when new ones go up.'
		},
		{
			icon: 'heart',
			title: 'Memberships',
			description:
				'Free or paid membership tiers, members-only events, and membership cards in Apple Wallet or Google Wallet.'
		},
		{
			icon: 'check',
			title: 'Polls and Announcements',
			description:
				'Ask the group, then tell the group. Announcements go out by email, in the app or on Telegram, right away or at a time you pick.'
		},
		{
			icon: 'eye',
			title: 'No Ads, Ever',
			description: 'Your members see your events, not advertising. No trackers either.'
		}
	],
	benefits: {
		title: 'Why Community Organizers Pick Revel',
		items: [
			'Events, members and announcements in one place instead of five apps',
			'Recurring series take the busywork out of weekly meetups',
			'Potluck boards put an end to four bowls of hummus and zero forks',
			'No subscription: free events and RSVPs cost nothing',
			'Members-only events for when the group needs its own space',
			'Open source, so you can self-host whenever you want'
		]
	},
	cta: {
		title: 'Ready to Give Your Community a Home?',
		description: 'Look around the demo, or run it yourself. No credit card needed.',
		buttons: [
			{ text: 'Try the Live Demo', href: 'https://demo.letsrevel.io', variant: 'primary' },
			{ text: 'Self-Host (GitHub)', href: 'https://github.com/letsrevel', variant: 'secondary' },
			{ text: 'Contact Us', href: 'mailto:contact@letsrevel.io', variant: 'outline' }
		]
	},
	faq: [
		{
			question: 'How is Revel different from Meetup?',
			answer:
				'Meetup charges organizers a subscription. On Revel, free events and RSVPs cost nothing and your members never see ads. You also get ticketing, memberships and potluck boards in the same place, and you can self-host the whole thing.'
		},
		{
			question: "What's a potluck board?",
			answer:
				"A shared list for an event. You suggest what's needed, guests claim what they'll bring, and anyone can add something. Items can be food, drinks, supplies, helping hands and more, so it works just as well for workdays and gear swaps as for dinners."
		},
		{
			question: 'Can I run members-only events?',
			answer:
				'Yes. Create an organization with membership tiers and make an event members only, or keep it public. You can also reserve specific ticket tiers for specific membership tiers.'
		},
		{
			question: 'Is Revel really free?',
			answer:
				"Free events and RSVPs are free on our hosted version. Paid tickets carry a fee of 1.5% + €0.25 per transaction, and online membership payments a fee of 1.5% with no fixed fee. Stripe's own processing fee comes on top of both. Self-hosting is free under the MIT license."
		},
		{
			question: 'What kinds of communities use Revel?',
			answer:
				'Book clubs, running groups, makerspaces, supper clubs, professional networks, hobby groups and queer collectives. Any group that wants more than a list of events gets a lot out of organizations, series and memberships.'
		}
	],
	relatedPages: [
		'club-membership-management',
		'eventbrite-alternative',
		'self-hosted-event-platform'
	]
};

export const communityFirstEventPlatformDE: LandingPageContent = {
	slug: 'community-first-event-platform',
	locale: 'de',
	meta: {
		title: 'Community-Event-Plattform: mehr als Ticketing | Revel',
		description:
			'Für Gruppen, die sich immer wieder treffen. Organisationen, Mitgliedschaften, wiederkehrende Veranstaltungsreihen, Potluck-Listen, Umfragen und Ankündigungen. Gratis für kostenlose Events, und Open Source.',
		keywords:
			'community event plattform, meetup alternative, wiederkehrende events, veranstaltungsreihen, mitgliederverwaltung, potluck organisieren, community aufbauen'
	},
	hero: {
		headline: 'Bau eine Community auf, nicht nur eine Gästeliste',
		subheadline:
			'Organisationen, Mitgliedschaften, wiederkehrende Events und Potluck-Listen für Gruppen, deren Leute immer wiederkommen.'
	},
	intro: {
		paragraphs: [
			'Die meisten Event-Tools behandeln jedes Treffen wie einen einmaligen Verkauf. So funktionieren Communities aber nicht. Monat für Monat tauchen dieselben Gesichter auf, irgendwer bringt immer die Klappstühle mit, und der Gruppenchat erledigt einen Job, für den er nie gedacht war.',
			'Revel gibt deiner Gruppe ein richtiges Zuhause. Erstelle eine Organisation, richte eine Veranstaltungsreihe ein und lass Leute dir folgen, damit sie vom nächsten Event erfahren. Mit einer Potluck-Liste klärt ihr, wer was mitbringt, mit einer Umfrage findet ihr den Termin, und Ankündigungen verschickst du per E-Mail, in der App oder über Telegram.',
			'Buchclubs, Laufgruppen, Makerspaces, Supper Clubs, queere Kollektive: Wenn deine Leute immer wiederkommen, ist Revel für dich gemacht. Und für kostenlose Events ist es gratis.'
		]
	},
	features: [
		{
			icon: 'users',
			title: 'Organisationen und Rollen',
			description:
				'Ein Zuhause für deine Gruppe, mit Team-Rollen und fein abgestuften Berechtigungen, damit die richtigen Leute Events bearbeiten, Gäste einchecken oder Ankündigungen verschicken können.'
		},
		{
			icon: 'clipboard',
			title: 'Potluck-Listen',
			description:
				'Schlag vor, was gebraucht wird, lass Gäste Sachen übernehmen und sieh auf einen Blick, ob überhaupt jemand Teller mitbringt. Essen, Getränke, Material oder ein zusätzliches Paar Hände.'
		},
		{
			icon: 'globe',
			title: 'Veranstaltungsreihen',
			description:
				'Richte ein wöchentliches oder monatliches Event einmal ein, und Revel legt die Termine an. Wer einer Reihe folgt, erfährt, wenn neue Termine online gehen.'
		},
		{
			icon: 'heart',
			title: 'Mitgliedschaften',
			description:
				'Kostenlose oder bezahlte Mitgliedschaftsstufen, Events nur für Mitglieder und Mitgliedskarten in Apple Wallet oder Google Wallet.'
		},
		{
			icon: 'check',
			title: 'Umfragen und Ankündigungen',
			description:
				'Frag die Gruppe, dann sag der Gruppe Bescheid. Ankündigungen gehen per E-Mail, in der App oder über Telegram raus, sofort oder zu einem Zeitpunkt deiner Wahl.'
		},
		{
			icon: 'eye',
			title: 'Niemals Werbung',
			description: 'Deine Mitglieder sehen deine Events, keine Werbung. Und auch keine Tracker.'
		}
	],
	benefits: {
		title: 'Warum Community-Organisator*innen Revel wählen',
		items: [
			'Events, Mitglieder und Ankündigungen an einem Ort statt in fünf Apps',
			'Veranstaltungsreihen nehmen dir den Kleinkram bei wöchentlichen Treffen ab',
			'Potluck-Listen machen Schluss mit vier Schüsseln Hummus und null Gabeln',
			'Kein Abo: Kostenlose Events und RSVPs kosten nichts',
			'Events nur für Mitglieder, wenn die Gruppe einen eigenen Raum braucht',
			'Open Source, du kannst Revel also jederzeit selbst hosten'
		]
	},
	cta: {
		title: 'Bereit, deiner Community ein Zuhause zu geben?',
		description: 'Schau dich in der Demo um oder betreibe Revel selbst. Keine Kreditkarte nötig.',
		buttons: [
			{ text: 'Live-Demo ausprobieren', href: 'https://demo.letsrevel.io', variant: 'primary' },
			{
				text: 'Selbst hosten (GitHub)',
				href: 'https://github.com/letsrevel',
				variant: 'secondary'
			},
			{ text: 'Kontakt', href: 'mailto:contact@letsrevel.io', variant: 'outline' }
		]
	},
	faq: [
		{
			question: 'Was unterscheidet Revel von Meetup?',
			answer:
				'Meetup verlangt von Veranstalter*innen ein Abo. Bei Revel kosten kostenlose Events und RSVPs nichts, und deine Mitglieder sehen nie Werbung. Außerdem bekommst du Ticketing, Mitgliedschaften und Potluck-Listen an einem Ort, und du kannst das Ganze selbst hosten.'
		},
		{
			question: 'Was ist eine Potluck-Liste?',
			answer:
				'Eine gemeinsame Liste für ein Event. Du schlägst vor, was gebraucht wird, Gäste tragen ein, was sie mitbringen, und alle können etwas ergänzen. Das können Essen, Getränke, Material, helfende Hände und mehr sein, deshalb funktioniert es für Arbeitseinsätze und Tauschbörsen genauso gut wie für Abendessen.'
		},
		{
			question: 'Kann ich Events nur für Mitglieder anbieten?',
			answer:
				'Ja. Erstelle eine Organisation mit Mitgliedschaftsstufen und mach ein Event nur für Mitglieder zugänglich, oder lass es öffentlich. Du kannst auch bestimmte Ticketstufen für bestimmte Mitgliedschaftsstufen reservieren.'
		},
		{
			question: 'Ist Revel wirklich kostenlos?',
			answer:
				'Kostenlose Events und RSVPs sind in unserer gehosteten Version gratis. Für bezahlte Tickets fällt eine Gebühr von 1,5% + 0,25€ pro Transaktion an, für Online-Zahlungen von Mitgliedschaften eine Gebühr von 1,5% ohne Fixbetrag. Die Bearbeitungsgebühr von Stripe kommt in beiden Fällen hinzu. Selbst hosten ist unter der MIT-Lizenz kostenlos.'
		},
		{
			question: 'Welche Communities nutzen Revel?',
			answer:
				'Buchclubs, Laufgruppen, Makerspaces, Supper Clubs, berufliche Netzwerke, Hobbygruppen und queere Kollektive. Jede Gruppe, die mehr will als eine Liste von Events, hat viel von Organisationen, Reihen und Mitgliedschaften.'
		}
	],
	relatedPages: [
		'club-membership-management',
		'eventbrite-alternative',
		'self-hosted-event-platform'
	]
};

export const communityFirstEventPlatformIT: LandingPageContent = {
	slug: 'community-first-event-platform',
	locale: 'it',
	meta: {
		title: 'Piattaforma per eventi di community, oltre il ticketing | Revel',
		description:
			'Per i gruppi che si ritrovano ancora e ancora. Organizzazioni, membership, serie di eventi ricorrenti, bacheche potluck, sondaggi e annunci. Gratis per gli eventi gratuiti, e open source.',
		keywords:
			'piattaforma eventi community, alternativa a meetup, eventi ricorrenti, gestione membri, gestione associazione, organizzare un potluck, creare una community'
	},
	hero: {
		headline: 'Costruisci una community, non solo una lista di invitati',
		subheadline:
			'Organizzazioni, membership, eventi ricorrenti e bacheche potluck per i gruppi in cui le persone continuano a tornare.'
	},
	intro: {
		paragraphs: [
			"La maggior parte degli strumenti per eventi tratta ogni incontro come una vendita isolata. Le community non funzionano così. Mese dopo mese si rivedono le stesse facce, c'è sempre qualcuno che porta le sedie pieghevoli, e la chat di gruppo fa un lavoro per cui non è mai stata pensata.",
			"Revel dà al tuo gruppo una vera casa. Crea un'organizzazione, imposta una serie ricorrente e lascia che le persone ti seguano, così sapranno del prossimo evento. Usa una bacheca potluck per decidere chi porta cosa, un sondaggio per fissare la data, e gli annunci via email, nell'app o su Telegram.",
			'Club del libro, gruppi di corsa, makerspace, supper club, collettivi queer: se le tue persone continuano a tornare, Revel è fatto per te. Ed è gratis per gli eventi gratuiti.'
		]
	},
	features: [
		{
			icon: 'users',
			title: 'Organizzazioni e ruoli',
			description:
				'Una casa per il tuo gruppo, con ruoli per lo staff e permessi dettagliati, così le persone giuste possono modificare gli eventi, fare il check-in degli ospiti o inviare annunci.'
		},
		{
			icon: 'clipboard',
			title: 'Bacheche potluck',
			description:
				"Suggerisci cosa serve, lascia che gli ospiti si prenotino le cose da portare e vedi a colpo d'occhio se qualcuno porta i piatti. Cibo, bevande, materiale o un paio di mani in più."
		},
		{
			icon: 'globe',
			title: 'Serie ricorrenti',
			description:
				'Imposta una volta sola un evento settimanale o mensile e Revel crea le date. Chi segue una serie viene avvisato quando ne escono di nuove.'
		},
		{
			icon: 'heart',
			title: 'Membership',
			description:
				'Livelli di membership gratuiti o a pagamento, eventi riservati ai membri e tessere di membership in Apple Wallet o Google Wallet.'
		},
		{
			icon: 'check',
			title: 'Sondaggi e annunci',
			description:
				"Chiedi al gruppo, poi avvisa il gruppo. Gli annunci partono via email, nell'app o su Telegram, subito o all'ora che scegli tu."
		},
		{
			icon: 'eye',
			title: 'Niente pubblicità, mai',
			description: 'I tuoi membri vedono i tuoi eventi, non la pubblicità. E nemmeno tracker.'
		}
	],
	benefits: {
		title: 'Perché chi organizza community sceglie Revel',
		items: [
			'Eventi, membri e annunci in un unico posto invece che in cinque app',
			'Le serie ricorrenti ti tolgono il lavoro noioso dei meetup settimanali',
			'Le bacheche potluck mettono fine a quattro ciotole di hummus e zero forchette',
			'Nessun abbonamento: eventi gratuiti e RSVP non costano nulla',
			'Eventi riservati ai membri, per quando il gruppo ha bisogno di uno spazio tutto suo',
			'Open source, quindi puoi fare self-hosting quando vuoi'
		]
	},
	cta: {
		title: 'Vuoi dare una casa alla tua community?',
		description:
			"Dai un'occhiata alla demo, oppure gestiscilo in autonomia. Nessuna carta di credito richiesta.",
		buttons: [
			{ text: 'Prova la demo live', href: 'https://demo.letsrevel.io', variant: 'primary' },
			{ text: 'Self-host (GitHub)', href: 'https://github.com/letsrevel', variant: 'secondary' },
			{ text: 'Contattaci', href: 'mailto:contact@letsrevel.io', variant: 'outline' }
		]
	},
	faq: [
		{
			question: 'In cosa Revel è diverso da Meetup?',
			answer:
				'Meetup fa pagare un abbonamento a chi organizza. Su Revel gli eventi gratuiti e gli RSVP non costano nulla e i tuoi membri non vedono mai pubblicità. In più hai biglietteria, membership e bacheche potluck nello stesso posto, e puoi ospitare tutto sul tuo server.'
		},
		{
			question: "Cos'è una bacheca potluck?",
			answer:
				'Una lista condivisa per un evento. Tu suggerisci cosa serve, gli ospiti si prenotano quello che porteranno e chiunque può aggiungere qualcosa. Si può trattare di cibo, bevande, materiale, mani in più e altro ancora, quindi funziona per giornate di lavoro e scambi di attrezzatura tanto quanto per le cene.'
		},
		{
			question: 'Posso organizzare eventi solo per i membri?',
			answer:
				"Sì. Crea un'organizzazione con livelli di membership e rendi un evento riservato ai membri, oppure lascialo pubblico. Puoi anche riservare specifici livelli di biglietto a specifici livelli di membership."
		},
		{
			question: 'Revel è davvero gratuito?',
			answer:
				"Eventi gratuiti e RSVP sono gratis sulla nostra versione hosted. I biglietti a pagamento hanno una commissione dell\'1,5% + €0,25 per transazione, i pagamenti online delle membership una commissione dell'1,5% senza quota fissa. In entrambi i casi si aggiunge la commissione di Stripe. Il self-hosting è gratuito con licenza MIT."
		},
		{
			question: 'Che tipo di community usano Revel?',
			answer:
				'Club del libro, gruppi di corsa, makerspace, supper club, network professionali, gruppi di hobby e collettivi queer. Ogni gruppo che vuole più di una semplice lista di eventi trova molto di utile in organizzazioni, serie e membership.'
		}
	],
	relatedPages: [
		'club-membership-management',
		'eventbrite-alternative',
		'self-hosted-event-platform'
	]
};

export const communityFirstEventPlatformES: LandingPageContent = {
	slug: 'community-first-event-platform',
	locale: 'es',
	meta: {
		title: 'Plataforma de eventos para comunidades, más que venta de entradas | Revel',
		description:
			'Para grupos que se reúnen una y otra vez. Organizaciones, membresías, series de eventos recurrentes, tablones de aportaciones, encuestas y anuncios. Gratis para eventos gratuitos, y de código abierto.',
		keywords:
			'plataforma de eventos para comunidades, alternativa a meetup, eventos recurrentes, gestión de socios, gestión de membresías, organizar comida compartida, crear comunidad'
	},
	hero: {
		headline: 'Crea una comunidad, no solo una lista de asistencia',
		subheadline:
			'Organizaciones, membresías, eventos recurrentes y tablones de aportaciones para grupos cuya gente siempre vuelve.'
	},
	intro: {
		paragraphs: [
			'La mayoría de las herramientas de eventos tratan cada encuentro como una venta puntual. Las comunidades no funcionan así. Las mismas caras aparecen mes tras mes, siempre hay alguien que trae las sillas plegables y el chat del grupo hace un trabajo para el que nunca se pensó.',
			'Revel le da a tu grupo un hogar de verdad. Crea una organización, configura una serie recurrente y deja que la gente te siga para enterarse del próximo evento. Usa un tablón de aportaciones para organizar quién trae qué, una encuesta para decidir la fecha y anuncios por correo electrónico, en la app o por Telegram.',
			'Clubes de lectura, grupos de running, espacios maker, supper clubs, colectivos queer: si tu gente siempre vuelve, Revel está hecho para ti. Y es gratis para eventos gratuitos.'
		]
	},
	features: [
		{
			icon: 'users',
			title: 'Organizaciones y roles',
			description:
				'Un hogar para tu grupo, con roles de equipo y permisos detallados, para que las personas adecuadas puedan editar eventos, hacer el check-in de la gente o enviar anuncios.'
		},
		{
			icon: 'clipboard',
			title: 'Tablones de aportaciones',
			description:
				'Propón lo que hace falta, deja que la gente se apunte a traer cosas y comprueba de un vistazo si alguien trae platos. Comida, bebida, material o un par de manos extra.'
		},
		{
			icon: 'globe',
			title: 'Series recurrentes',
			description:
				'Configura una sola vez un evento semanal o mensual y Revel crea las fechas. La gente puede seguir una serie para enterarse cuando se publican fechas nuevas.'
		},
		{
			icon: 'heart',
			title: 'Membresías',
			description:
				'Niveles de membresía gratuitos o de pago, eventos solo para miembros y carnés de miembro en Apple Wallet o Google Wallet.'
		},
		{
			icon: 'check',
			title: 'Encuestas y anuncios',
			description:
				'Pregunta al grupo y luego cuéntaselo al grupo. Los anuncios salen por correo electrónico, en la app o por Telegram, al momento o a la hora que elijas.'
		},
		{
			icon: 'eye',
			title: 'Sin anuncios, nunca',
			description: 'Tus miembros ven tus eventos, no publicidad. Y tampoco hay rastreadores.'
		}
	],
	benefits: {
		title: 'Por qué quienes organizan comunidades eligen Revel',
		items: [
			'Eventos, miembros y anuncios en un solo sitio en lugar de en cinco apps',
			'Las series recurrentes te quitan el trabajo pesado de las quedadas semanales',
			'Los tablones de aportaciones acaban con cuatro cuencos de hummus y cero tenedores',
			'Sin suscripción: los eventos gratuitos y las confirmaciones de asistencia no cuestan nada',
			'Eventos solo para miembros para cuando el grupo necesita su propio espacio',
			'Código abierto, así que puedes alojarlo tú cuando quieras'
		]
	},
	cta: {
		title: '¿Quieres darle un hogar a tu comunidad?',
		description: 'Echa un vistazo a la demo o instálalo por tu cuenta. Sin tarjeta de crédito.',
		buttons: [
			{ text: 'Probar la demo en vivo', href: 'https://demo.letsrevel.io', variant: 'primary' },
			{
				text: 'Alojar tu instancia (GitHub)',
				href: 'https://github.com/letsrevel',
				variant: 'secondary'
			},
			{ text: 'Contáctanos', href: 'mailto:contact@letsrevel.io', variant: 'outline' }
		]
	},
	faq: [
		{
			question: '¿En qué se diferencia Revel de Meetup?',
			answer:
				'Meetup cobra una suscripción a quienes organizan. En Revel, los eventos gratuitos y las confirmaciones de asistencia no cuestan nada y tus miembros nunca ven anuncios. Además tienes venta de entradas, membresías y tablones de aportaciones en el mismo sitio, y puedes alojarlo todo tú.'
		},
		{
			question: '¿Qué es un tablón de aportaciones?',
			answer:
				'Una lista compartida para un evento. Tú propones lo que hace falta, la gente se apunta a lo que va a traer y cualquiera puede añadir algo. Puede ser comida, bebida, material, manos que ayuden y más, así que funciona igual de bien para jornadas de trabajo e intercambios de material que para cenas.'
		},
		{
			question: '¿Puedo hacer eventos solo para miembros?',
			answer:
				'Sí. Crea una organización con niveles de membresía y haz que un evento sea solo para miembros, o déjalo público. También puedes reservar tipos de entrada concretos para niveles de membresía concretos.'
		},
		{
			question: '¿Revel es realmente gratis?',
			answer:
				'Los eventos gratuitos y las confirmaciones de asistencia son gratis en nuestra versión alojada. Las entradas de pago tienen una comisión del 1,5 % + 0,25 € por transacción, y los pagos de membresías en línea una comisión del 1,5 % sin importe fijo. En ambos casos se suma la comisión de procesamiento de Stripe. Alojarlo tú es gratis bajo la licencia MIT.'
		},
		{
			question: '¿Qué tipo de comunidades usan Revel?',
			answer:
				'Clubes de lectura, grupos de running, espacios maker, supper clubs, redes profesionales, grupos de aficiones y colectivos queer. Cualquier grupo que quiera algo más que una lista de eventos sacará mucho partido de las organizaciones, las series y las membresías.'
		}
	],
	relatedPages: [
		'club-membership-management',
		'eventbrite-alternative',
		'self-hosted-event-platform'
	]
};

export const communityFirstEventPlatformPT: LandingPageContent = {
	slug: 'community-first-event-platform',
	locale: 'pt',
	meta: {
		title: 'Plataforma de eventos para comunidades, mais do que bilhética | Revel',
		description:
			'Para grupos que se encontram vezes sem conta. Organizações, adesões, séries de eventos recorrentes, quadros de contribuições, sondagens e anúncios. Gratuito para eventos gratuitos, e de código aberto.',
		keywords:
			'plataforma de eventos para comunidades, alternativa ao meetup, eventos recorrentes, gestão de membros, gestão de sócios, organizar refeição partilhada, criar comunidade'
	},
	hero: {
		headline: 'Cria uma comunidade, não só uma lista de presenças',
		subheadline:
			'Organizações, adesões, eventos recorrentes e quadros de contribuições para grupos onde as pessoas voltam sempre.'
	},
	intro: {
		paragraphs: [
			'A maioria das ferramentas de eventos trata cada encontro como uma venda avulsa. As comunidades não funcionam assim. As mesmas caras aparecem mês após mês, há sempre alguém que traz as cadeiras dobráveis, e o chat do grupo faz um trabalho para o qual nunca foi pensado.',
			'O Revel dá ao teu grupo uma casa a sério. Cria uma organização, configura uma série recorrente e deixa que as pessoas te sigam para saberem do próximo evento. Usa um quadro de contribuições para combinar quem traz o quê, uma sondagem para decidir a data, e anúncios por e-mail, na app ou no Telegram.',
			'Clubes de leitura, grupos de corrida, espaços maker, supper clubs, coletivos queer: se a tua gente volta sempre, o Revel foi feito para ti. E é gratuito para eventos gratuitos.'
		]
	},
	features: [
		{
			icon: 'users',
			title: 'Organizações e funções',
			description:
				'Uma casa para o teu grupo, com funções de equipa e permissões detalhadas, para que as pessoas certas possam editar eventos, fazer o check-in de quem chega ou enviar anúncios.'
		},
		{
			icon: 'clipboard',
			title: 'Quadros de contribuições',
			description:
				'Sugere o que é preciso, deixa as pessoas reservarem itens e vê num relance se alguém vai trazer pratos. Comida, bebidas, material ou um par de mãos extra.'
		},
		{
			icon: 'globe',
			title: 'Séries recorrentes',
			description:
				'Configura uma única vez um evento semanal ou mensal e o Revel cria as datas. As pessoas podem seguir uma série para saberem quando saem datas novas.'
		},
		{
			icon: 'heart',
			title: 'Adesões',
			description:
				'Níveis de adesão gratuitos ou pagos, eventos só para membros e cartões de membro na Apple Wallet ou na Google Wallet.'
		},
		{
			icon: 'check',
			title: 'Sondagens e anúncios',
			description:
				'Pergunta ao grupo e depois avisa o grupo. Os anúncios saem por e-mail, na app ou no Telegram, de imediato ou à hora que escolheres.'
		},
		{
			icon: 'eye',
			title: 'Publicidade, nunca',
			description:
				'Os teus membros veem os teus eventos, não publicidade. E também não há rastreadores.'
		}
	],
	benefits: {
		title: 'Porque é que quem organiza comunidades escolhe o Revel',
		items: [
			'Eventos, membros e anúncios num só sítio, em vez de cinco apps',
			'As séries recorrentes tiram-te o trabalho chato dos encontros semanais',
			'Os quadros de contribuições acabam com quatro taças de húmus e zero garfos',
			'Sem subscrição: eventos gratuitos e confirmações de presença não custam nada',
			'Eventos só para membros, para quando o grupo precisa do seu próprio espaço',
			'Código aberto, por isso podes alojá-lo tu quando quiseres'
		]
	},
	cta: {
		title: 'Queres dar uma casa à tua comunidade?',
		description: 'Explora a demo ou aloja o Revel tu mesmo. Não é preciso cartão de crédito.',
		buttons: [
			{
				text: 'Experimentar a demo em direto',
				href: 'https://demo.letsrevel.io',
				variant: 'primary'
			},
			{
				text: 'Alojar a tua própria instância (GitHub)',
				href: 'https://github.com/letsrevel',
				variant: 'secondary'
			},
			{ text: 'Contacta-nos', href: 'mailto:contact@letsrevel.io', variant: 'outline' }
		]
	},
	faq: [
		{
			question: 'Em que é que o Revel é diferente do Meetup?',
			answer:
				'O Meetup cobra uma subscrição a quem organiza. No Revel, eventos gratuitos e confirmações de presença não custam nada e os teus membros nunca veem publicidade. Tens também bilhética, adesões e quadros de contribuições no mesmo sítio, e podes alojar tudo tu.'
		},
		{
			question: 'O que é um quadro de contribuições?',
			answer:
				'Uma lista partilhada para um evento. Sugeres o que é preciso, as pessoas reservam o que vão trazer e qualquer pessoa pode acrescentar algo. Pode ser comida, bebidas, material, mãos para ajudar e mais, por isso funciona tão bem para dias de trabalho e trocas de material como para jantares.'
		},
		{
			question: 'Posso fazer eventos só para membros?',
			answer:
				'Sim. Cria uma organização com níveis de adesão e torna um evento exclusivo para membros, ou mantém-no público. Também podes reservar tipos de bilhete específicos para níveis de adesão específicos.'
		},
		{
			question: 'O Revel é mesmo gratuito?',
			answer:
				'Eventos gratuitos e confirmações de presença são grátis na nossa versão alojada. Os bilhetes pagos têm uma taxa de 1,5 % + 0,25 € por transação, e os pagamentos de adesões online uma taxa de 1,5 % sem valor fixo. Em ambos os casos acresce a taxa de processamento da Stripe. Alojar a tua própria instância é gratuito com a licença MIT.'
		},
		{
			question: 'Que tipos de comunidades usam o Revel?',
			answer:
				'Clubes de leitura, grupos de corrida, espaços maker, supper clubs, redes profissionais, grupos de passatempos e coletivos queer. Qualquer grupo que queira mais do que uma lista de eventos tira muito partido das organizações, das séries e das adesões.'
		}
	],
	relatedPages: [
		'club-membership-management',
		'eventbrite-alternative',
		'self-hosted-event-platform'
	]
};

export const communityFirstEventPlatformFR: LandingPageContent = {
	slug: 'community-first-event-platform',
	locale: 'fr',
	meta: {
		title: "Plateforme d'événements communautaire, bien plus que la billetterie | Revel",
		description:
			"Pour les groupes qui se retrouvent encore et encore. Organisations, adhésions, séries d'événements récurrents, tableaux de repas partagé, sondages et annonces. Gratuit pour les événements gratuits, et open source.",
		keywords:
			'plateforme événementielle communautaire, alternative à meetup, événements récurrents, gestion des membres, gestion des adhésions, organiser un repas partagé, animer une communauté'
	},
	hero: {
		headline: 'Crée une communauté, pas juste une liste de noms',
		subheadline:
			"Organisations, adhésions, événements récurrents et tableaux de repas partagé pour les groupes où l'on revient encore et encore."
	},
	intro: {
		paragraphs: [
			"La plupart des outils événementiels traitent chaque rencontre comme une vente ponctuelle. Les communautés ne fonctionnent pas comme ça. Les mêmes têtes reviennent mois après mois, il y a toujours quelqu'un pour apporter les chaises pliantes, et le groupe de discussion fait un travail pour lequel il n'a jamais été conçu.",
			"Revel offre un vrai chez-soi à ton groupe. Crée une organisation, mets en place une série récurrente et laisse les gens te suivre pour qu'ils soient au courant du prochain événement. Utilise un tableau de repas partagé pour savoir qui apporte quoi, un sondage pour fixer la date, et des annonces par e-mail, dans l'appli ou sur Telegram.",
			"Clubs de lecture, groupes de course, fablabs, supper clubs, collectifs queer : si tes membres reviennent encore et encore, Revel est fait pour toi. Et c'est gratuit pour les événements gratuits."
		]
	},
	features: [
		{
			icon: 'users',
			title: 'Organisations et rôles',
			description:
				"Un chez-soi pour ton groupe, avec des rôles d'équipe et des permissions détaillées, pour que les bonnes personnes puissent modifier les événements, enregistrer les arrivées ou envoyer des annonces."
		},
		{
			icon: 'clipboard',
			title: 'Tableaux de repas partagé',
			description:
				"Indique ce qu'il faut, laisse les gens réserver ce qu'ils apportent et vois d'un coup d'œil si quelqu'un pense aux assiettes. Nourriture, boissons, matériel ou un coup de main en plus."
		},
		{
			icon: 'globe',
			title: 'Séries récurrentes',
			description:
				'Configure une seule fois un événement hebdomadaire ou mensuel, et Revel crée les dates. Les gens peuvent suivre une série pour savoir quand de nouvelles dates sont publiées.'
		},
		{
			icon: 'heart',
			title: 'Adhésions',
			description:
				"Niveaux d'adhésion gratuits ou payants, événements réservés aux membres et cartes de membre dans Apple Wallet ou Google Wallet."
		},
		{
			icon: 'check',
			title: 'Sondages et annonces',
			description:
				"Demande au groupe, puis informe le groupe. Les annonces partent par e-mail, dans l'appli ou sur Telegram, tout de suite ou au moment que tu choisis."
		},
		{
			icon: 'eye',
			title: 'Jamais de publicité',
			description: 'Tes membres voient tes événements, pas de la pub. Et aucun traqueur non plus.'
		}
	],
	benefits: {
		title: 'Pourquoi les personnes qui animent des communautés choisissent Revel',
		items: [
			'Événements, membres et annonces au même endroit, au lieu de cinq applis',
			"Les séries récurrentes t'épargnent les tâches répétitives des rencontres hebdomadaires",
			'Avec les tableaux de repas partagé, fini les quatre bols de houmous et zéro fourchette',
			"Pas d'abonnement : les événements gratuits et les RSVP ne coûtent rien",
			'Des événements réservés aux membres, pour quand le groupe a besoin de son propre espace',
			"Open source, donc tu peux l'auto-héberger quand tu veux"
		]
	},
	cta: {
		title: "Envie d'offrir un chez-soi à ta communauté ?",
		description: 'Fais un tour sur la démo, ou héberge-le toi-même. Aucune carte bancaire requise.',
		buttons: [
			{ text: 'Tester la démo live', href: 'https://demo.letsrevel.io', variant: 'primary' },
			{
				text: 'Auto-héberger (GitHub)',
				href: 'https://github.com/letsrevel',
				variant: 'secondary'
			},
			{ text: 'Nous contacter', href: 'mailto:contact@letsrevel.io', variant: 'outline' }
		]
	},
	faq: [
		{
			question: 'En quoi Revel est-il différent de Meetup ?',
			answer:
				'Meetup fait payer un abonnement aux personnes qui organisent. Sur Revel, les événements gratuits et les RSVP ne coûtent rien, et tes membres ne voient jamais de publicité. Tu as aussi la billetterie, les adhésions et les tableaux de repas partagé au même endroit, et tu peux tout auto-héberger.'
		},
		{
			question: "Qu'est-ce qu'un tableau de repas partagé ?",
			answer:
				"Une liste commune pour un événement. Tu indiques ce qu'il faut, les gens réservent ce qu'ils vont apporter, et tout le monde peut ajouter quelque chose. Ça peut être de la nourriture, des boissons, du matériel, des coups de main et plus encore, donc ça marche aussi bien pour les journées de chantier et les échanges de matériel que pour les dîners."
		},
		{
			question: 'Puis-je organiser des événements réservés aux membres ?',
			answer:
				"Oui. Crée une organisation avec des niveaux d'adhésion et réserve un événement aux membres, ou garde-le public. Tu peux aussi réserver certains types de billets à certains niveaux d'adhésion."
		},
		{
			question: 'Revel est-il vraiment gratuit ?',
			answer:
				"Les événements gratuits et les RSVP sont gratuits sur notre version hébergée. Les billets payants sont soumis à des frais de 1,5 % + 0,25 € par transaction, et les paiements d'adhésion en ligne à des frais de 1,5 % sans montant fixe. Les frais de traitement de Stripe s'ajoutent dans les deux cas. L'auto-hébergement est gratuit sous licence MIT."
		},
		{
			question: 'Quels types de communautés utilisent Revel ?',
			answer:
				"Clubs de lecture, groupes de course, fablabs, supper clubs, réseaux professionnels, groupes de loisirs et collectifs queer. Tout groupe qui veut plus qu'une liste d'événements tire beaucoup des organisations, des séries et des adhésions."
		}
	],
	relatedPages: [
		'club-membership-management',
		'eventbrite-alternative',
		'self-hosted-event-platform'
	]
};
