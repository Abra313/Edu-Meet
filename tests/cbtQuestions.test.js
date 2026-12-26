import assert from 'node:assert/strict';
import test from 'node:test';
import { validateCbtQuestions } from '../src/lib/cbtQuestions.js';

test('allows a question with no options and no correct answer', () => {
  const [question] = validateCbtQuestions([{
    text: 'Explain your answer.',
    options: ['', '', '', ''],
    correctAnswer: null,
  }]);

  assert.equal(question.correctAnswer, null);
  assert.deepEqual(question.options, ['', '', '', '']);
});

test('allows some blank options when the correct answer is populated', () => {
  const [question] = validateCbtQuestions([{
    text: 'Choose the available answer.',
    options: ['Available answer', '', '', ''],
    correctAnswer: 0,
  }]);

  assert.equal(question.correctAnswer, 0);
});

test('requires the correct answer to refer to a populated option', () => {
  assert.throws(
    () => validateCbtQuestions([{
      text: 'Choose the available answer.',
      options: ['Available answer', '', '', ''],
      correctAnswer: 1,
    }]),
    /Select the correct answer/
  );
});
