import { expect, it } from 'vitest';
import { dailyDeal, dealCode, duelCode, readDeal } from '../src/game/deal';
import { createRun } from '../src/game/reducer';

it('rolls over at midnight WIB', () => {
  const end = Date.parse('2026-12-29T16:59:59.999Z');
  expect(dailyDeal(end)).toEqual(dailyDeal(end - 86399999));
  expect(dailyDeal(end)).not.toEqual(dailyDeal(end + 1));
});

it('round trips the exact game and ignores case', () => {
  for (const difficulty of ['casual','trader','tycoon'] as const) {
    for (const seed of [0, 123456789, 0xffffffff]) {
      const invite = readDeal(' ' + dealCode({ seed, difficulty }).toLowerCase() + ' ')!;
      expect(invite).toEqual({ seed, difficulty });
      expect(createRun(invite.difficulty, invite.seed)).toEqual(createRun(difficulty, seed));
    }
  }
});

it('rejects unsupported editions, seeds and difficulty values', () => {
  const code = dealCode(dailyDeal());
  for (const input of ['', 'X' + code.slice(1), code.slice(0,2)+'9-AB', code.slice(0,4)+'ZZZZZZZ',code+'/']) {
    expect(readDeal(input)).toBeNull();
  }
});

it('treats the rival score as a friendly target, preserving the original shuffle', () => {
  const deal = dailyDeal();
  for (const rivalScore of [0, 1, 67045000, Number.MAX_SAFE_INTEGER]) {
    const invite = readDeal(duelCode(deal, rivalScore))!;
    expect(invite).toEqual({ ...deal, rivalScore });
    expect(dealCode(invite)).toEqual(dealCode(deal));
  }
  for (const suffix of ['-','-no-way','-1.5','-ZZZZZZZZZZZ']) expect(readDeal(dealCode(deal)+suffix)).toBeNull();
});
