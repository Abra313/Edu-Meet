export function validateCbtQuestions(questions) {
  if (!Array.isArray(questions)) {
    throw new Error('Import the questions from a PDF and review them before publishing.');
  }
  if (!questions.length) throw new Error('Add at least one question to this exam.');

  return questions.map((question, index) => {
    if (!question || typeof question.text !== 'string' || !question.text.trim()) {
      throw new Error(`Enter the text for question ${index + 1}.`);
    }
    if (!Array.isArray(question.options) || question.options.length !== 4
      || question.options.some((option) => typeof option !== 'string')) {
      throw new Error(`Question ${index + 1} has invalid answer choices.`);
    }

    const options = question.options.map((option) => option.trim());
    const hasOptions = options.some(Boolean);
    if (hasOptions && (!Number.isInteger(question.correctAnswer)
      || question.correctAnswer < 0
      || question.correctAnswer > 3
      || !options[question.correctAnswer])) {
      throw new Error(`Select the correct answer for question ${index + 1} from its available choices.`);
    }

    return {
      text: question.text.trim(),
      options,
      correctAnswer: hasOptions ? question.correctAnswer : null,
    };
  });
}
