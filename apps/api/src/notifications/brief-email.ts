import type { AgentDebrief } from '../../types/agent-debrief';
import { briefAgentEntries, briefAgentsText } from './brief-agents';
import type {
  MarketEventDateBasis,
  MarketEventStatus,
  MarketEventTimeBasis,
  MarketEventTimePrecision,
  OfficialAgencyId,
} from '../../types/market-calendar';
import { officialAttribution } from '../market/calendar/market-calendar.copy';
import {
  actions,
  emailShell,
  entries,
  escapeHtml,
  fine,
  footerLink,
  paragraph,
  rows,
  sectionTitle,
  stats,
  type Tone,
} from './email-layout';

/** An official US release, already formatted by the market calendar. */
export type BriefMarketEvent = {
  title: string;
  agencyId: OfficialAgencyId;
  agency: string;
  scheduledAt: string;
  timePrecision: MarketEventTimePrecision;
  timeBasis: MarketEventTimeBasis;
  dateBasis?: MarketEventDateBasis;
  status: MarketEventStatus;
  actualText: string | null;
  previousText: string | null;
  sourceUrl: string;
  /** When Oren retrieved the published value; BLS asks that it be cited. */
  retrievedAt?: string | null;
};

export type BriefEmailFacts = {
  date: string;
  zone?: string;
  value?: number;
  valueVerified?: boolean;
  usedHourlyClose?: boolean;
  pnlGap?: 'baseline' | 'current' | 'previous' | 'activity';
  pnl?: number | null;
  narrative?: string | null;
  hasHoldings?: boolean;
  moves: { ticker: string; usd: number }[];
  stories: {
    headline: string;
    url: string;
    source?: string;
    summary?: string;
    ticker?: string;
  }[];
  events?: BriefMarketEvent[];
  /** What the user's agents did in the window; absent for users without agents. */
  agents?: AgentDebrief;
};

const currency = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

const money = (amount: number) => currency.format(amount);
const change = (amount: number) =>
  amount > 0 ? '+' + money(amount) : money(amount);
const dateLabel = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC',
});

function eventClock(zone: string | undefined) {
  const options = (timeZone: string) => ({
    day: new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }),
    time: new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    }),
  });
  try {
    return options(zone || 'America/New_York');
  } catch {
    // An unknown stored time zone falls back to New York, the market's zone.
    return options('America/New_York');
  }
}

function storyLink(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password)
      return url.href;
  } catch {
    // Unlinkable stories render without a link.
    return undefined;
  }
}

export function renderBriefEmail(
  facts: BriefEmailFacts,
  settings: string,
  stop: string,
) {
  const date = dateLabel.format(new Date(facts.date + 'T00:00:00Z'));
  const { pnl, value } = facts;
  const lead = facts.moves[0];
  const stories = facts.stories.flatMap((story) => {
    const url = storyLink(story.url);
    return url ? [{ ...story, url }] : [];
  });
  const leadStory = stories[0];
  const agentEntries = briefAgentEntries(facts.agents, settings);
  const clock = eventClock(facts.zone);
  const events = (facts.events ?? []).flatMap((event) => {
    const url = storyLink(event.sourceUrl);
    const at = new Date(event.scheduledAt);
    if (!url || Number.isNaN(at.getTime())) return [];
    const day = clock.day.format(at);
    const usually =
      event.timeBasis === 'customary' || event.dateBasis === 'computed';
    const when =
      event.timePrecision === 'date'
        ? day
        : `${day}, ${usually ? 'usually ' : ''}${clock.time.format(at)}`;
    const result = [
      event.actualText ? `Actual ${event.actualText}` : '',
      event.previousText ? `Previous ${event.previousText}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return [{ ...event, url, when, result }];
  });
  const retrieved = events
    .flatMap((event) =>
      event.actualText && event.retrievedAt
        ? [new Date(event.retrievedAt)]
        : [],
    )
    .filter((at) => !Number.isNaN(at.getTime()))
    .sort((a, b) => b.getTime() - a.getTime())[0];
  // Each agency's required notice, plus the retrieval date BLS asks for.
  const eventCredit = [
    ...officialAttribution(events.map((event) => event.agencyId)).notices,
    retrieved
      ? `Published values retrieved from the agencies on ${clock.day.format(retrieved)}.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');
  const marketRead = !leadStory
    ? ''
    : leadStory.ticker
      ? `On my radar this morning: ${leadStory.ticker}.`
      : facts.hasHoldings
        ? 'I pulled the stories most relevant to the stocks you hold.'
        : 'I pulled a few headlines from the sectors you follow.';
  const performanceRead =
    pnl == null
      ? ''
      : pnl === 0
        ? 'Your tracked portfolio was flat after accounting for deposits and withdrawals.'
        : `Your tracked portfolio was ${pnl > 0 ? 'up' : 'down'} ${money(Math.abs(pnl))} after accounting for deposits and withdrawals.`;
  const moveRead = lead
    ? `${lead.ticker} made the biggest move in your starting holdings, with a ${change(lead.usd)} price impact.`
    : '';
  const newsFirst =
    facts.narrative === 'holdings-news' || facts.narrative === 'sector-news';
  const portfolioRead = [performanceRead, moveRead].filter(Boolean).join(' ');
  const note =
    (newsFirst ? [marketRead, portfolioRead] : [portfolioRead, marketRead])
      .filter(Boolean)
      .join(' ') ||
    (agentEntries.length && value == null
      ? 'Here’s what your agents did since the last brief.'
      : 'Here’s your Oren wallet snapshot for this morning.');
  const subject =
    pnl != null && pnl !== 0
      ? `Morning Brief · Portfolio ${pnl > 0 ? 'up' : 'down'} ${money(Math.abs(pnl))}`
      : 'Morning Brief from Oren';
  const pnlTone: Tone | undefined =
    pnl == null || pnl === 0 ? undefined : pnl < 0 ? 'down' : 'up';
  const snapshot: { label: string; amount: string; tone?: Tone }[] = [
    ...(value == null
      ? []
      : [
          {
            label: facts.valueVerified
              ? 'Tracked wallet value'
              : 'Estimated wallet value',
            amount: money(value),
          },
        ]),
    ...(pnl == null
      ? []
      : [
          {
            label: 'Daily P&L',
            amount: change(pnl),
            tone: pnlTone,
          },
        ]),
  ];
  const reasons = {
    baseline:
      'Daily P&L needs two consecutive morning snapshots for this wallet.',
    current:
      'Daily P&L is missing because we couldn’t verify this morning’s wallet value.',
    previous:
      'Daily P&L is missing because we couldn’t verify yesterday’s wallet value.',
    activity:
      'Daily P&L is missing because we couldn’t reconcile wallet activity between snapshots.',
  };
  const snapshotDetail = [
    value == null ? '' : 'Includes tracked stocks and USDC.',
    facts.usedHourlyClose && value != null
      ? 'Where live prices were unavailable, we used the last completed hourly close for the same token.'
      : '',
    pnl == null && (facts.hasHoldings || value != null)
      ? facts.pnlGap
        ? reasons[facts.pnlGap]
        : 'We couldn’t verify daily P&L for this wallet.'
      : '',
  ]
    .filter(Boolean)
    .join(' ');
  const signoff = 'Oren · Your investment copilot';
  const storyContext = (story: (typeof stories)[number]) =>
    [story.ticker, story.source].filter(Boolean).join(' · ');
  const text = [
    date,
    'Good morning,',
    note,
    snapshot.length || snapshotDetail
      ? [
          ...snapshot.map(({ label, amount }) => label + ' — ' + amount),
          snapshotDetail,
        ]
          .filter(Boolean)
          .join('\n')
      : '',
    briefAgentsText(agentEntries),
    facts.moves.length
      ? [
          'What moved your portfolio',
          ...facts.moves.map(({ ticker, usd }) => ticker + '  ' + change(usd)),
        ].join('\n')
      : '',
    stories.length
      ? [
          'On my radar',
          ...stories.map((story) =>
            [storyContext(story), story.headline, story.summary, story.url]
              .filter(Boolean)
              .join('\n'),
          ),
        ].join('\n\n')
      : '',
    events.length
      ? [
          'Official US data: today and the next 48 hours',
          ...events.map((event) =>
            [
              `${event.when} · ${event.title}`,
              [event.agency, event.result].filter(Boolean).join(' · '),
              event.url,
            ]
              .filter(Boolean)
              .join('\n'),
          ),
          eventCredit,
        ]
          .filter(Boolean)
          .join('\n\n')
      : '',
    signoff,
    `Open Oren: ${new URL('/app', settings).href}\nEmail preferences: ${settings}\nUnsubscribe: ${stop}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const greeting = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    timeZone: 'UTC',
  }).format(new Date(facts.date + 'T00:00:00Z'));
  const html = emailShell({
    origin: settings,
    subject,
    preheader: note,
    scene: 'valley',
    statement: 'Good morning.',
    payoff: `Here’s your ${greeting}.`,
    content: [
      paragraph(escapeHtml(note)),
      stats(
        snapshot.map(({ label, amount, tone }) => ({
          label,
          value: amount,
          tone,
        })),
      ),
      snapshotDetail ? fine(snapshotDetail) : '',
      agentEntries.length
        ? sectionTitle('What your agents did') + entries(agentEntries)
        : '',
      facts.moves.length
        ? sectionTitle('What moved your portfolio') +
          rows(
            facts.moves.map(({ ticker, usd }) => ({
              label: ticker,
              value: change(usd),
              tone: usd < 0 ? 'down' : usd > 0 ? 'up' : undefined,
            })),
          )
        : '',
      stories.length
        ? sectionTitle('On my radar') +
          entries(
            stories.map((story) => ({
              context: storyContext(story),
              title: story.headline,
              href: story.url,
              summary: story.summary,
            })),
          )
        : '',
      events.length
        ? sectionTitle('Official US data: today and the next 48 hours') +
          entries(
            events.map((event) => ({
              context: event.when,
              title: event.title,
              href: event.url,
              summary: [event.agency, event.result].filter(Boolean).join(' · '),
            })),
          ) +
          (eventCredit ? fine(eventCredit) : '')
        : '',
      actions({ label: 'Open Oren', href: new URL('/app', settings).href }),
    ].join(''),
    reason: 'You get this because the Morning Brief is on.',
    links: [
      footerLink('Email preferences', settings),
      footerLink('Unsubscribe', stop),
    ],
  });

  return { subject, text, html };
}
