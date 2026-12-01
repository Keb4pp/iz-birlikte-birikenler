import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeAnswer,
  letterCount,
  scoreAnswer,
  createRound,
  evaluateGuess,
  DEMO_QUESTIONS,
} from '../src/engine/wordEngine.js';
import {
  generateArrowword,
  validateArrowword,
  demoArrowwordEntries,
} from '../src/engine/crosswordEngine.js';

test('wordEngine: Turkish normalization and letterCount', () => {
  assert.equal(normalizeAnswer('üzengi'), 'ÜZENGİ');
  assert.equal(normalizeAnswer('ışık'), 'IŞIK');
  assert.equal(normalizeAnswer('İstanbul çiğ köfte!'), 'İSTANBULÇİĞKÖFTE');
  assert.equal(letterCount('ÜZENGİ'), 6);
  assert.equal(letterCount(''), 0);
  assert.equal(letterCount(null), 0);
});

test('wordEngine: evaluateGuess handles Turkish casing and punctuation', () => {
  assert.equal(evaluateGuess('  üzengi ', 'ÜZENGİ'), true);
  assert.equal(evaluateGuess('binicilik', 'BİNİCİLİK'), true);
  assert.equal(evaluateGuess('isik', 'IŞIK'), false);
});

test('wordEngine: scoreAnswer calculates base and speedBonus', () => {
  const s1 = scoreAnswer({ answer: 'EYER', revealedCount: 0, elapsedSeconds: 0 });
  assert.equal(s1.base, 400);
  assert.equal(s1.speedBonus, 50);
  assert.equal(s1.total, 450);

  const s2 = scoreAnswer({ answer: 'EYER', revealedCount: 10, elapsedSeconds: 100 });
  assert.equal(s2.base, 100);
  assert.equal(s2.speedBonus, 0);
  assert.equal(s2.total, 100);
});

test('wordEngine: createRound produces 14 questions (2 per length 4..10)', () => {
  const round = createRound(DEMO_QUESTIONS);
  assert.equal(round.length, 14);
  for (let idx = 0; idx < 7; idx++) {
    const expectedLen = 4 + idx;
    assert.equal(letterCount(round[idx * 2].answer), expectedLen);
    assert.equal(letterCount(round[idx * 2 + 1].answer), expectedLen);
  }
  assert.throws(() => createRound([]), /4 harfli soru sayısı 2'den az/);
});

test('crosswordEngine: generates valid arrowword grids without collisions', () => {
  for (let run = 0; run < 15; run++) {
    const res = generateArrowword(demoArrowwordEntries(), 15, 100);
    assert.ok(res !== null, 'Expected crossword generator to succeed');
    assert.equal(validateArrowword(res.grid, res.entries).ok, true);

    const acrossSet = new Set(res.entries.filter((e) => e.direction === 'across').map((e) => `${e.row}:${e.col}:${e.answer}`));
    const downSet = new Set(res.entries.filter((e) => e.direction === 'down').map((e) => `${e.row}:${e.col}:${e.answer}`));

    for (let r = 0; r < res.size; r++) {
      let c = 0;
      while (c < res.size) {
        if (res.grid[r][c]?.kind === 'letter') {
          const startC = c;
          let word = '';
          while (c < res.size && res.grid[r][c]?.kind === 'letter') {
            word += res.grid[r][c].char;
            c++;
          }
          if (word.length >= 2) {
            assert.ok(acrossSet.has(`${r}:${startC}:${word}`), `Invalid horizontal run "${word}" at (${r},${startC})`);
          }
        } else c++;
      }
    }

    for (let c = 0; c < res.size; c++) {
      let r = 0;
      while (r < res.size) {
        if (res.grid[r][c]?.kind === 'letter') {
          const startR = r;
          let word = '';
          while (r < res.size && res.grid[r][c]?.kind === 'letter') {
            word += res.grid[r][c].char;
            r++;
          }
          if (word.length >= 2) {
            assert.ok(downSet.has(`${startR}:${c}:${word}`), `Invalid vertical run "${word}" at (${startR},${c})`);
          }
        } else r++;
      }
    }
  }
});
