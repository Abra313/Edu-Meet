const questionHeader = (line) => {
  const labeled = line.match(/^(?:question|q)\s*(\d{1,3})\s*[:.)-]\s*(.*)$/i);
  if (labeled) return { number: Number(labeled[1]), text: labeled[2] };
  const numbered = line.match(/^(\d{1,3})\s*[.)]\s*(.*)$/);
  return numbered ? { number: Number(numbered[1]), text: numbered[2] } : null;
};

function optionMarkers(line) {
  const markerPattern = /(?:^|\s)(?:\(([A-D])\)|([A-D])[.)])\s+/gi;
  const markers = [...line.matchAll(markerPattern)].map((match) => ({
    letter: (match[1] || match[2]).toUpperCase(),
    start: match.index + match[0].length,
    markerStart: match.index,
  }));
  return markers.map((marker, index) => ({
    ...marker,
    text: line.slice(marker.start, markers[index + 1]?.markerStart ?? line.length).trim(),
  }));
}

function parseAnswerPairs(line, answers) {
  const pairPattern = /(?:^|[\s,;|])(\d{1,3})\s*(?:[.):\-]\s*|\s+)\(?([A-D])\)?(?=$|[\s,;|])/gi;
  for (const match of line.matchAll(pairPattern)) {
    answers.set(Number(match[1]), match[2].toUpperCase().charCodeAt(0) - 65);
  }
}

function addOption(question, letter, text) {
  const index = letter.charCodeAt(0) - 65;
  if (index < 0 || index > 3) return;
  question.options[index] = question.options[index]
    ? `${question.options[index]} ${text}`.trim()
    : text.trim();
}

function lastFilledOptionIndex(options) {
  for (let index = options.length - 1; index >= 0; index -= 1) {
    if (options[index]) return index;
  }
  return -1;
}

function isOrderedOptionSequence(options) {
  return options.length > 0
    && options[0].letter === 'A'
    && options.every((option, index) => option.letter === String.fromCharCode(65 + index));
}

export function parseCbtQuestionText(rawText) {
  const lines = String(rawText || '')
    .replace(/\u00a0/g, ' ')
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const answerKey = new Map();
  const parsedQuestions = [];
  let currentQuestion = null;
  let readingAnswerKey = false;

  const saveCurrentQuestion = () => {
    if (currentQuestion) parsedQuestions.push(currentQuestion);
    currentQuestion = null;
  };

  for (const line of lines) {
    const keyHeading = line.match(/^(?:answer\s*key|answers?)(?:\s*[:\-]\s*(.*))?$/i);
    if (keyHeading) {
      saveCurrentQuestion();
      readingAnswerKey = true;
      if (keyHeading[1]) parseAnswerPairs(keyHeading[1], answerKey);
      continue;
    }
    if (readingAnswerKey) {
      parseAnswerPairs(line, answerKey);
      continue;
    }

    const header = questionHeader(line);
    if (header) {
      saveCurrentQuestion();
      currentQuestion = { number: header.number, text: '', options: ['', '', '', ''], correctAnswer: null };
      const inlineOptions = optionMarkers(header.text);
      if (isOrderedOptionSequence(inlineOptions) && inlineOptions.length >= 2) {
        currentQuestion.text = header.text.slice(0, inlineOptions[0].markerStart).trim();
        inlineOptions.forEach((option) => addOption(currentQuestion, option.letter, option.text));
      } else {
        currentQuestion.text = header.text.trim();
      }
      continue;
    }

    if (!currentQuestion) continue;

    const inlineAnswer = line.match(/\b(?:correct\s+)?(?:answer|ans)\s*[:\-]\s*\(?([A-D])\)?\s*$/i);
    if (inlineAnswer) {
      currentQuestion.correctAnswer = inlineAnswer[1].toUpperCase().charCodeAt(0) - 65;
      const answerLabel = inlineAnswer[0];
      const stem = line.slice(0, line.length - answerLabel.length).trim();
      if (stem) {
        if (currentQuestion.options.some(Boolean)) {
          const lastOption = lastFilledOptionIndex(currentQuestion.options);
          currentQuestion.options[lastOption] = `${currentQuestion.options[lastOption]} ${stem}`.trim();
        } else {
          currentQuestion.text = `${currentQuestion.text} ${stem}`.trim();
        }
      }
      continue;
    }

    const options = optionMarkers(line);
    if (options.length && (
      !line.slice(0, options[0].markerStart).trim()
      || (options.length >= 2 && isOrderedOptionSequence(options))
    )) {
      const prefix = line.slice(0, options[0].markerStart).trim();
      if (prefix) {
        if (currentQuestion.options.some(Boolean)) {
          const lastOption = lastFilledOptionIndex(currentQuestion.options);
          currentQuestion.options[lastOption] = `${currentQuestion.options[lastOption]} ${prefix}`.trim();
        } else {
          currentQuestion.text = `${currentQuestion.text} ${prefix}`.trim();
        }
      }
      options.forEach((option) => addOption(currentQuestion, option.letter, option.text));
      continue;
    }

    if (currentQuestion.options.some(Boolean)) {
      const lastOption = lastFilledOptionIndex(currentQuestion.options);
      currentQuestion.options[lastOption] = `${currentQuestion.options[lastOption]} ${line}`.trim();
    } else {
      currentQuestion.text = `${currentQuestion.text} ${line}`.trim();
    }
  }
  saveCurrentQuestion();

  if (!parsedQuestions.length) {
    throw new Error('No numbered questions were found. Use question numbers followed by a period or parenthesis.');
  }
  if (parsedQuestions.length > 200) {
    throw new Error('This PDF contains more than 200 questions. Split it into smaller exam files.');
  }

  const questions = parsedQuestions.map((question) => {
    const options = question.options.map((option) => option.trim());
    const answer = question.correctAnswer ?? answerKey.get(question.number) ?? null;
    return {
      text: question.text.trim(),
      options,
      correctAnswer: answer !== null && options[answer] ? answer : null,
    };
  });
  return {
    questions,
    answerKeyCount: questions.filter((question) => question.correctAnswer !== null).length,
  };
}
