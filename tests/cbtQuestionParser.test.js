import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCbtQuestionText } from '../src/lib/cbtQuestionParser.js';

test('parses numbered questions and maps an answer key', () => {
  const parsed = parseCbtQuestionText(`Science test
1. What do plants need for photosynthesis?
A) Water and light
B) Sand and salt
C) Oil and soil
D) Smoke and dust
2) Which is a state of matter?
A. Rock
B. Sound
C. Liquid
D. Energy
Answer Key
1. A
2-C`);

  assert.equal(parsed.questions.length, 2);
  assert.equal(parsed.questions[0].text, 'What do plants need for photosynthesis?');
  assert.deepEqual(parsed.questions[0].options, ['Water and light', 'Sand and salt', 'Oil and soil', 'Smoke and dust']);
  assert.equal(parsed.questions[0].correctAnswer, 0);
  assert.equal(parsed.questions[1].correctAnswer, 2);
  assert.equal(parsed.answerKeyCount, 2);
});

test('parses inline choices, question-level answers, and wrapped options', () => {
  const parsed = parseCbtQuestionText(`1. Choose the correct answer. A) First choice B) Second choice C) Third choice D) Fourth choice
Correct answer: D
2. Which option is complete?
A) A wrapped
first option
B) Second option
C) Third option
D) Fourth option`);

  assert.equal(parsed.questions.length, 2);
  assert.deepEqual(parsed.questions[0].options, ['First choice', 'Second choice', 'Third choice', 'Fourth choice']);
  assert.equal(parsed.questions[0].correctAnswer, 3);
  assert.equal(parsed.questions[1].options[0], 'A wrapped first option');
  assert.equal(parsed.questions[1].correctAnswer, null);
  assert.equal(parsed.answerKeyCount, 1);
});

test('allows numbered questions without choices and ignores an unusable answer key', () => {
  const parsed = parseCbtQuestionText(`1. Explain why plants need sunlight.
2. Name one source of clean water.
Answer Key
1. A`);

  assert.equal(parsed.questions.length, 2);
  assert.equal(parsed.questions[0].correctAnswer, null);
  assert.deepEqual(parsed.questions[0].options, ['', '', '', '']);
  assert.equal(parsed.answerKeyCount, 0);
});

test('rejects documents without numbered questions', () => {
  assert.throws(
    () => parseCbtQuestionText('This document contains instructions but no exam items.'),
    /No numbered questions were found/
  );
});
