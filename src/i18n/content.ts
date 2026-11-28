import {
  AAC_CORE,
  AAC_THINGS,
  CARDS,
  GAMES,
  SENTENCES,
  SEQUENCES,
  SKILLS,
  TOY_PACKS,
  TRAIN_WORDS,
  TWO_WORD_PHRASES,
} from '../lib/content';
import { DOMAINS, LEVEL_LABEL } from '../lib/domains';
import { GUIDES, type Guide } from '../lib/guides';
import { EXERCISES, HINT_TEXT, type HintId } from '../lib/mirror/exercises';
import { ALL_TRIALS } from '../lib/room/trials';
import type { GameId, SkillId } from '../lib/types';

/**
 * Translated text for the content tables (cards, games, guides, the diagnostic card, Smart mirror and
 * Do as I say instructions). Keys are the ids used in the source tables, which stay the single source
 * of truth for ids, pictures, audio and game logic – only the words a person reads are swapped.
 *
 * applyContent() writes the chosen language into the tables in place, so every screen that reads
 * `card.word`, `GAME_BY_ID[id].title`, `GUIDES[id]` … shows the current language without changes.
 * English is captured from the tables when this module loads, before anything is swapped.
 */
export interface ContentPack {
  /** card id -> word */
  cards: Record<string, string>;
  /** sound-toy id -> name and the sound in the speech bubble */
  toys: Record<string, { name: string; say: string }>;
  /** syllable-train id -> syllables in order (the audio key stays the id) */
  trainWords: Record<string, string[]>;
  /** two-word phrase / sentence id -> words in order; word order may differ by language, so the emoji go along */
  phrases: Record<string, { text: string; emoji: string }[]>;
  /** picture-steps id -> title and one label per step */
  sequences: Record<string, { title: string; steps: string[] }>;
  /** request-board card id -> word */
  aac: Record<string, string>;
  games: Record<GameId, { title: string; tagline: string; modes: Record<string, string> }>;
  skills: Record<SkillId, { label: string; blurb: string }>;
  /** diagnostic area id -> title and item texts */
  domains: Record<string, { title: string; items: Record<string, string> }>;
  /** 0 = not yet, 1 = sometimes, 2 = yes */
  levels: [string, string, string];
  guides: Record<GameId, Guide>;
  mirror: {
    /** exercise id -> the finish screen title */
    finish: Record<string, string>;
    /** step id -> instruction (and the nudge for movements) */
    steps: Record<string, { say: string; nudge?: string }>;
    hints: Record<Exclude<HintId, 'move'>, string>;
  };
  /** Do as I say: instruction id -> instruction */
  room: Record<string, string>;
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const allToys = () => Object.values(TOY_PACKS).flat();
const allPhrases = () => [...TWO_WORD_PHRASES, ...SENTENCES];
const allSteps = () => Object.values(EXERCISES).flatMap((e) => e.steps);

function capture(): ContentPack {
  return {
    cards: Object.fromEntries(CARDS.map((c) => [c.id, c.word])),
    toys: Object.fromEntries(allToys().map((x) => [x.id, { name: x.name, say: x.say }])),
    trainWords: Object.fromEntries(TRAIN_WORDS.map((w) => [w.id, [...w.syllables]])),
    phrases: Object.fromEntries(allPhrases().map((p) => [p.id, clone(p.words)])),
    sequences: Object.fromEntries(SEQUENCES.map((s) => [s.id, { title: s.title, steps: s.steps.map((x) => x.label) }])),
    aac: Object.fromEntries([...AAC_CORE, ...AAC_THINGS].map((c) => [c.id, c.word])),
    games: Object.fromEntries(
      GAMES.map((g) => [g.id, { title: g.title, tagline: g.tagline, modes: Object.fromEntries(g.modes.map((m) => [m.id, m.label])) }]),
    ) as ContentPack['games'],
    skills: Object.fromEntries(SKILLS.map((s) => [s.id, { label: s.label, blurb: s.blurb }])) as ContentPack['skills'],
    domains: Object.fromEntries(DOMAINS.map((d) => [d.id, { title: d.title, items: Object.fromEntries(d.items.map((i) => [i.id, i.text])) }])),
    levels: [LEVEL_LABEL[0], LEVEL_LABEL[1], LEVEL_LABEL[2]],
    guides: clone(GUIDES),
    mirror: {
      finish: Object.fromEntries(Object.values(EXERCISES).map((e) => [e.id, e.finish])),
      steps: Object.fromEntries(allSteps().map((s) => [s.id, s.kind === 'reps' ? { say: s.say, nudge: s.nudge } : { say: s.say }])),
      hints: { ...HINT_TEXT },
    },
    room: Object.fromEntries(ALL_TRIALS.map((t) => [t.id, t.say])),
  };
}

/** The original English text, read from the tables before any language is applied. */
export const EN_CONTENT: ContentPack = capture();

/** Writes `pack` into the content tables; anything the pack lacks falls back to English. */
export function applyContent(pack: ContentPack): void {
  const en = EN_CONTENT;
  for (const c of CARDS) c.word = pack.cards[c.id] ?? en.cards[c.id];
  for (const x of allToys()) Object.assign(x, pack.toys[x.id] ?? en.toys[x.id]);
  for (const w of TRAIN_WORDS) w.syllables = [...(pack.trainWords[w.id] ?? en.trainWords[w.id])];
  for (const p of allPhrases()) p.words = clone(pack.phrases[p.id] ?? en.phrases[p.id]);
  for (const s of SEQUENCES) {
    const tr = pack.sequences[s.id] ?? en.sequences[s.id];
    s.title = tr.title;
    s.steps.forEach((step, i) => { step.label = tr.steps[i] ?? en.sequences[s.id].steps[i]; });
  }
  for (const c of [...AAC_CORE, ...AAC_THINGS]) c.word = pack.aac[c.id] ?? en.aac[c.id];
  for (const g of GAMES) {
    const tr = pack.games[g.id] ?? en.games[g.id];
    g.title = tr.title;
    g.tagline = tr.tagline;
    for (const m of g.modes) m.label = tr.modes[m.id] ?? en.games[g.id].modes[m.id];
  }
  for (const s of SKILLS) Object.assign(s, pack.skills[s.id] ?? en.skills[s.id]);
  for (const d of DOMAINS) {
    const tr = pack.domains[d.id];
    d.title = tr?.title ?? en.domains[d.id].title;
    for (const it of d.items) it.text = tr?.items[it.id] ?? en.domains[d.id].items[it.id];
  }
  ([0, 1, 2] as const).forEach((v) => { LEVEL_LABEL[v] = pack.levels[v] ?? en.levels[v]; });
  for (const id of Object.keys(GUIDES) as GameId[]) Object.assign(GUIDES[id], clone(pack.guides[id] ?? en.guides[id]));
  for (const e of Object.values(EXERCISES)) e.finish = pack.mirror.finish[e.id] ?? en.mirror.finish[e.id];
  for (const s of allSteps()) {
    const tr = pack.mirror.steps[s.id] ?? en.mirror.steps[s.id];
    s.say = tr.say;
    if (s.kind === 'reps') s.nudge = tr.nudge ?? en.mirror.steps[s.id].nudge ?? s.nudge;
  }
  Object.assign(HINT_TEXT, en.mirror.hints, pack.mirror.hints);
  for (const t of ALL_TRIALS) t.say = pack.room[t.id] ?? en.room[t.id];
}
