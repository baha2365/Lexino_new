import { afterEach, describe, expect, it } from 'vitest';
import { getLang, setLang, t, type Lang } from '../i18n';
import { en, type Messages } from '../i18n/ui.en';
import { kk } from '../i18n/ui.kk';
import { ru } from '../i18n/ui.ru';
import { EN_CONTENT, type ContentPack } from '../i18n/content';
import { KK_CONTENT } from '../i18n/content.kk';
import { RU_CONTENT } from '../i18n/content.ru';
import { phonemeKey, showSyllable } from '../i18n/syllables';
import { CARD_BY_ID, GAME_BY_ID, TRAIN_WORDS, TWO_WORD_PHRASES } from './content';
import { DOMAINS, LEVEL_LABEL } from './domains';
import { GUIDES } from './guides';
import { EXERCISES, HINT_TEXT } from './mirror/exercises';
import { ALL_TRIALS } from './room/trials';
import { insights, summarize } from './analytics';

const PACKS: [Lang, ContentPack][] = [['kk', KK_CONTENT], ['ru', RU_CONTENT]];
const UI: [Lang, Messages][] = [['kk', kk], ['ru', ru]];

afterEach(() => setLang('en'));

const placeholders = (m: Messages[keyof Messages]) =>
  new Set((typeof m === 'string' ? [m] : Object.values(m)).flatMap((s) => [...(s ?? '').matchAll(/\{(\w+)\}/g)].map((x) => x[1])));

describe('interface text', () => {
  it('starts in English outside a browser', () => {
    expect(getLang()).toBe('en');
  });

  it.each(UI)('%s uses only placeholders that English fills in', (_lang, msgs) => {
    for (const key of Object.keys(en) as (keyof Messages)[]) {
      const allowed = placeholders(en[key]);
      for (const p of placeholders(msgs[key])) expect(allowed, `${key}: {${p}}`).toContain(p);
    }
  });

  it('picks Russian plural forms', () => {
    setLang('ru');
    expect(t('dash.streak', { n: 1 })).toBe('🔥 1 день подряд');
    expect(t('dash.streak', { n: 3 })).toBe('🔥 3 дня подряд');
    expect(t('dash.streak', { n: 5 })).toBe('🔥 5 дней подряд');
  });

  it('keeps placeholders it has no value for (for tx)', () => {
    expect(t('pick.where')).toBe('Where is the {word}?');
    expect(t('diag.marked', { total: 28 })).toBe('{n} of 28 marked');
  });
});

describe('content translations', () => {
  it.each(PACKS)('%s covers every id', (_lang, pack) => {
    for (const k of ['cards', 'toys', 'trainWords', 'phrases', 'sequences', 'aac', 'room'] as const) {
      expect(Object.keys(pack[k]).sort(), k).toEqual(Object.keys(EN_CONTENT[k]).sort());
    }
    for (const [id, g] of Object.entries(EN_CONTENT.games)) {
      expect(Object.keys(pack.games[id as keyof typeof pack.games].modes).sort(), id).toEqual(Object.keys(g.modes).sort());
    }
    for (const [id, d] of Object.entries(EN_CONTENT.domains)) {
      expect(Object.keys(pack.domains[id]?.items ?? {}).sort(), id).toEqual(Object.keys(d.items).sort());
    }
    for (const [id, s] of Object.entries(EN_CONTENT.mirror.steps)) {
      expect(pack.mirror.steps[id]?.say, id).toBeTruthy();
      if (s.nudge) expect(pack.mirror.steps[id]?.nudge, id).toBeTruthy();
    }
    expect(Object.keys(pack.mirror.finish).sort()).toEqual(Object.keys(EN_CONTENT.mirror.finish).sort());
    for (const [id, s] of Object.entries(EN_CONTENT.sequences)) expect(pack.sequences[id].steps.length, id).toBe(s.steps.length);
    for (const [id, g] of Object.entries(EN_CONTENT.guides)) {
      const tr = pack.guides[id as keyof typeof pack.guides];
      for (const k of ['skills', 'materials', 'steps', 'tips', 'homeTasks', 'criteria'] as const) expect(tr[k].length, `${id}.${k}`).toBeGreaterThan(0);
      expect(tr.goal, id).not.toBe(g.goal);
    }
  });

  it('switches every table and restores English exactly', () => {
    setLang('kk');
    expect(CARD_BY_ID.cat.word).toBe('мысық');
    expect(GAME_BY_ID.room.title).toBe('Тапсырманы орында');
    expect(GAME_BY_ID.echo.modes[0].label).toBe('А О У И Э');
    expect(LEVEL_LABEL[2]).toBe('Иә');
    expect(DOMAINS[0].items[0].text).toMatch(/дауыс/);
    expect(GUIDES.pick.steps[0]).toMatch(/Кесе қайда/);
    expect(EXERCISES['fence-tube'].steps[0].say).toMatch(/қоршау/);
    expect(HINT_TEXT.smile).toMatch(/күлімде/i);
    expect(ALL_TRIALS.find((x) => x.id === 'cat-under-table')!.say).toBe('Мысықты үстелдің астына отырғыз.');
    expect(TWO_WORD_PHRASES.find((p) => p.id === 'give-ball')!.words.map((w) => w.text)).toEqual(['Доп', 'бер']);
    expect(TRAIN_WORDS.find((w) => w.id === 'ap-ple')!.syllables).toEqual(['ал', 'ма']);

    setLang('ru');
    expect(CARD_BY_ID.cat.word).toBe('кошка');
    setLang('en');
    expect(CARD_BY_ID.cat.word).toBe('cat');
    expect(GAME_BY_ID.room.title).toBe('Do as I say');
    expect(TRAIN_WORDS.find((w) => w.id === 'ap-ple')!.syllables).toEqual(['ap', 'ple']);
    expect(ALL_TRIALS.find((x) => x.id === 'cat-under-table')!.say).toBe('Put the cat under the table.');
  });

  it('writes the generated notes in the chosen language', () => {
    setLang('ru');
    expect(insights(summarize([]), 'Алия')[0].text).toMatch(/Звучащие игрушки/);
  });
});

describe('syllables', () => {
  it('shows Latin syllables in Cyrillic and plays them from the shared recordings', () => {
    expect(showSyllable('ma-ma')).toBe('ma-ma');
    setLang('ru');
    expect(showSyllable('ma-ma')).toBe('ма-ма');
    expect(showSyllable('e')).toBe('э');
    expect(phonemeKey('ма')).toBe('phonemes/ma');
    expect(phonemeKey('pup')).toBe('phonemes/pup');
    expect(phonemeKey('щен')).toBe('phonemes/щен');
  });
});
