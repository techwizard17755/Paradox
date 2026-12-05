const app = document.getElementById("app");
const toast = document.getElementById("toast");
const answerLetters = ["A", "B", "C", "D"];
const savedQuizzesKey = "paradox-local-quizzes";
const themes = [
  { id: "violet", name: "Dream", color: "#a98bff" },
  { id: "ocean", name: "Ocean", color: "#66e4d1" },
  { id: "citrus", name: "Citrus", color: "#d3ff72" },
  { id: "coral", name: "Coral", color: "#ff887c" },
  { id: "sunset", name: "Sunset", color: "#ffb36b" }
];

let questions = [newQuestion()];
let currentTheme = "violet";
let savedQuizId = null;
let selectedChessSquare = null;
let pollingTimer = null;
let currentRoom = null;
let pollInProgress = false;
let dreidelSpinInProgress = false;
let chessMoveInProgress = false;
let activeTableScene = null;
let tableSceneImport = null;
let tableSceneGeneration = 0;
let currentTableSnapshot = null;
let lastSnapshotSignature = null;
let previousRoomSnapshot = null;
let toastTimer = null;

function newQuestion() {
  return {
    prompt: "",
    type: "MultipleChoice",
    options: ["", ""],
    correctOptionIndex: 0,
    acceptedAnswers: [""],
    answerPoints: [10],
    rarestAnswerScoring: false,
    timeLimitSeconds: 20
  };
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function notify(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 3200);
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(body?.detail || body?.title || "Something went wrong. Please try again.");
    error.status = response.status;
    throw error;
  }
  return body;
}

function post(url, body, headers = {}) {
  return api(url, {
    method: "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
    headers
  });
}

function readSession(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key) || "null");
  } catch {
    sessionStorage.removeItem(key);
    return null;
  }
}

function markPlayerDisconnected(player) {
  if (!player?.pin || !player.playerId) return;
  const url = `/api/games/${encodeURIComponent(player.pin)}/players/disconnect`;
  const body = JSON.stringify({ playerId: player.playerId });
  const payload = new Blob([body], { type: "application/json" });
  if (navigator.sendBeacon?.(url, payload)) return;
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true
  }).catch(error => console.error("Could not notify the game that this player disconnected.", error));
}

function setTheme(theme = "violet") {
  app.dataset.theme = themes.some(candidate => candidate.id === theme) ? theme : "violet";
}

function setNav(active, view = routeFor().page) {
  document.body.dataset.page = view;
  document.querySelectorAll(".nav-link").forEach(link => {
    const isActive = link.dataset.page === active;
    link.classList.toggle("active", isActive);
    if (isActive) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}

function routeFor(pathname = window.location.pathname) {
  const path = pathname.replace(/\/+$/, "").toLowerCase() || "/";
  if (path === "/" || path === "/join") return { page: "join" };
  if (path === "/create") return { page: "create" };
  if (path === "/my-games" || path === "/my-quizzes") return { page: "my-games" };
  const tableGame = path.match(/^\/games\/(chess|dreidel)\/(\d{6})$/);
  if (tableGame)
    return { page: "table-game", gameType: tableGame[1] === "chess" ? "Chess" : "Dreidel", pin: tableGame[2] };
  const room = path.match(/^\/(host|play)\/(\d{6})$/);
  if (room) return { page: room[1], pin: room[2] };
  return { page: "not-found" };
}

function setPath(path, replace = false) {
  if (window.location.pathname === path && !window.location.search && !window.location.hash) return;
  if (replace) window.history.replaceState(null, "", path);
  else window.history.pushState(null, "", path);
}

function navigateTo(path, replace = false) {
  setPath(path, replace);
  renderRoute();
}

function stopPolling() {
  clearInterval(pollingTimer);
  pollingTimer = null;
  currentRoom = null;
  pollInProgress = false;
  clearActiveTableScene();
  currentTableSnapshot = null;
  selectedChessSquare = null;
  lastSnapshotSignature = null;
  previousRoomSnapshot = null;
}

function resetBuilder() {
  questions = [newQuestion()];
  currentTheme = "violet";
  savedQuizId = null;
}

function renderRoute() {
  document.body.classList.add("v2-mode");
  const route = routeFor();
  if (route.page === "join") return renderJoin();
  if (route.page === "create") return renderBuilder();
  if (route.page === "my-games") return renderMyGames();
  if (route.page === "table-game") {
    const tablePlayer = readSession("paradox-table-player");
    if (tablePlayer?.pin === route.pin && tablePlayer.gameType === route.gameType)
      return startPolling("table", tablePlayer);
  }
  if (route.page === "host") {
    const host = readSession("paradox-host");
    if (host?.pin === route.pin) return startPolling("host", host);
  }
  if (route.page === "play") {
    const player = readSession("paradox-player");
    if (player?.pin === route.pin) return startPolling("player", player);
  }
  return navigateTo("/join", true);
}

function renderJoin() {
  stopPolling();
  setTheme();
  setNav("join");
  app.innerHTML = `
    <section class="hero hero-v2">
      <div class="decor-board" aria-hidden="true">
        <div class="quiz-preview">
          <div class="preview-line"><span>QUICK QUIZ</span><span class="preview-tag">LIVE</span></div>
          <div class="preview-question">Which one doesn't belong?</div>
          <div class="preview-answer">A. A quiet library</div>
          <div class="preview-answer correct">B. A loud concert</div>
          <div class="preview-answer">C. A sleeping cat</div>
        </div>
        <div class="float-tile tile-one">✦</div><div class="float-tile tile-two">◈</div><div class="float-tile tile-three">✧</div>
      </div>
      <div class="solar-system" aria-hidden="true">
        <div class="solar-sun"></div>
        <div class="solar-orbit solar-orbit-one"><span class="solar-planet planet-aqua"></span></div>
        <div class="solar-orbit solar-orbit-two"><span class="solar-planet planet-rose"></span></div>
        <div class="solar-orbit solar-orbit-three"><span class="solar-planet planet-saturn"><span class="solar-rings"></span></span></div>
        <div class="solar-orbit solar-orbit-four"><span class="solar-planet planet-gold"></span></div>
      </div>
      <div class="hero-copy-block">
        <p class="eyebrow"><span class="eyebrow-mark">✦</span> A quiz night, reimagined</p>
        <h1>Think fast.<br><em>Have fun.</em></h1>
        <p class="hero-copy">Jump into a live quiz with your crew. Pick a nickname, bring your best guesses, and see who comes out on top.</p>
        <div class="hero-actions">
          <button class="primary-btn" data-action="focus-pin">Enter a game PIN <span aria-hidden="true">→</span></button>
          <a class="secondary-btn" href="/create" data-page="create" data-app-link>Build a quiz ✦</a>
        </div>
        <a class="home-games-hint" href="#table-games">Scroll down for Chess and Dreidel <span aria-hidden="true">↓</span></a>
        <div class="social-proof"><div class="avatar-stack"><span class="avatar">J</span><span class="avatar">M</span><span class="avatar">A</span></div><span>Better together, one question at a time</span></div>
      </div>
      <form class="join-card" data-form="pin">
        <span class="card-kicker">Ready when you are</span>
        <h2>Join the game</h2>
        <p>Ask your host for the six-digit PIN and you’re in.</p>
        <label class="field-label" for="game-pin">Game PIN</label>
        <input id="game-pin" class="pin-input" name="pin" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000 000" required aria-label="Six-digit game PIN">
        <button class="primary-btn" type="submit">Let’s play <span aria-hidden="true">→</span></button>
        <div class="join-footnote"><span aria-hidden="true">✦</span> No account needed. Just a little friendly competition.</div>
      </form>
    </section>
    <section class="home-games" id="table-games" aria-labelledby="home-games-title">
      <div class="home-games-heading">
        <p class="eyebrow"><span class="eyebrow-mark">✦</span> More ways to play</p>
        <h2 id="home-games-title">Bring your crew together.</h2>
        <p>Host a room, share the PIN, and join in as a player.</p>
      </div>
      <div class="home-game-grid">
        <article class="home-game-card chess-card">
          <span class="home-game-icon" aria-hidden="true">♞</span>
          <h3>Chess</h3>
          <p>Challenge a friend to a classic two-player match.</p>
          <form data-form="table-host" data-game-type="Chess">
            <label class="field-label" for="chess-host-name">Your player name</label>
            <input id="chess-host-name" class="text-field" name="username" maxlength="20" placeholder="e.g. Alex" autocomplete="nickname" required>
            <button class="primary-btn" type="submit">Chess <span aria-hidden="true">→</span></button>
          </form>
        </article>
        <article class="home-game-card dreidel-card">
          <span class="home-game-icon" aria-hidden="true">ס</span>
          <h3>Dreidel</h3>
          <p>Gather up to 12 players for a lively game of dreidel.</p>
          <form data-form="table-host" data-game-type="Dreidel">
            <label class="field-label" for="dreidel-host-name">Your player name</label>
            <input id="dreidel-host-name" class="text-field" name="username" maxlength="20" placeholder="e.g. Alex" autocomplete="nickname" required>
            <button class="primary-btn" type="submit">Dreidel <span aria-hidden="true">→</span></button>
          </form>
        </article>
      </div>
      <p class="home-games-note">Both games are played online. Use the PIN field above to join a room.</p>
    </section>`;
}

function renderBuilder(savedQuiz = null) {
  stopPolling();
  if (savedQuiz) {
    savedQuizId = savedQuiz.id;
    currentTheme = themes.some(theme => theme.id === savedQuiz.theme) ? savedQuiz.theme : "violet";
    questions = savedQuiz.questions.length
      ? savedQuiz.questions.map(normalizeSavedQuestion)
      : [newQuestion()];
  } else {
    savedQuizId = null;
  }
  setTheme(currentTheme);
  setNav("create");
  app.innerHTML = `
    <div class="content-heading">
      <p class="eyebrow"><span class="eyebrow-mark">✦</span> Your quiz studio</p>
      <h1>${savedQuiz ? "Edit your game." : "Build a quiz."}</h1>
      <p>Write questions, choose a look, and host a live game your friends can join with one PIN.</p>
    </div>
    <section class="builder-layout">
      <form class="builder-main" data-form="create">
        <label class="field-label" for="quiz-name">Give your quiz a name</label>
        <input id="quiz-name" class="text-field" name="quizName" maxlength="80" value="${escapeHtml(savedQuiz?.quizName || "")}" placeholder="e.g. The Great Movie Mix-Up" required>
        <label class="field-label" for="quiz-description" style="margin-top:17px">Add a short introduction <span style="color:var(--dim);font-weight:500">(optional)</span></label>
        <textarea id="quiz-description" class="text-field quiz-description" name="description" maxlength="280" placeholder="Set the scene before everyone plays…">${escapeHtml(savedQuiz?.description || "")}</textarea>
        <span class="field-label" style="margin-top:18px">Pick your quiz look</span>
        <div class="theme-options" role="radiogroup" aria-label="Quiz color theme">
          ${themes.map(theme => `
            <label class="theme-choice" style="--swatch:${theme.color}">
              <input type="radio" name="theme" value="${theme.id}" ${theme.id === currentTheme ? "checked" : ""}>
              <span class="theme-swatch">${theme.name}</span>
            </label>`).join("")}
        </div>
        <div id="question-list" class="question-list"></div>
        <div class="builder-actions">
          <button class="secondary-btn" type="button" data-action="add-question"><span aria-hidden="true">＋</span> Add a question</button>
          <div class="builder-action-buttons">
            <button class="secondary-btn" type="button" data-action="save-quiz">Save to My Games</button>
            <button class="primary-btn" type="submit">Host game <span aria-hidden="true">→</span></button>
          </div>
        </div>
        <p class="save-note">${savedQuiz ? "Edit your game, then save to update it." : "Saved games stay in this browser on this device."}</p>
      </form>
      <aside class="builder-aside">
        <span class="card-kicker">Quick tips</span>
        <h3>Make it a moment.</h3>
        <p>A great quiz is easy to jump into and a little hard to forget.</p>
        <div class="aside-divider"></div>
        <div class="tip-row"><span class="tip-icon">✓</span><span>Keep each question short and snappy.</span></div>
        <div class="tip-row"><span class="tip-icon">◷</span><span>Pick a timer that keeps the room buzzing.</span></div>
        <div class="tip-row"><span class="tip-icon">✦</span><span>Try choice, survey, and typed-answer questions.</span></div>
        <div class="tip-row"><span class="tip-icon">🎨</span><span>Choose a color palette and add a welcome note.</span></div>
      </aside>
    </section>`;
  drawQuestionCards();
}

function normalizeSavedQuestion(question) {
  const supportedTypes = ["MultipleChoice", "Survey", "TypeAnswer"];
  const timeLimits = [10, 15, 20, 30, 45, 60];
  return {
    prompt: typeof question.prompt === "string" ? question.prompt : "",
    type: supportedTypes.includes(question.type) ? question.type : "MultipleChoice",
    options: Array.isArray(question.options) ? question.options : ["", ""],
    correctOptionIndex: Number.isInteger(question.correctOptionIndex) ? question.correctOptionIndex : 0,
    acceptedAnswers: Array.isArray(question.acceptedAnswers) && question.acceptedAnswers.length
      ? question.acceptedAnswers
      : [""],
    answerPoints: Array.isArray(question.answerPoints) ? question.answerPoints : [10],
    rarestAnswerScoring: Boolean(question.rarestAnswerScoring),
    timeLimitSeconds: timeLimits.includes(question.timeLimitSeconds) ? question.timeLimitSeconds : 20
  };
}

function readSavedQuizzes() {
  let stored;
  try {
    stored = localStorage.getItem(savedQuizzesKey);
  } catch {
    throw new Error("Your browser blocked access to saved games.");
  }
  if (!stored) return [];

  let quizzes;
  try {
    quizzes = JSON.parse(stored);
  } catch {
    throw new Error("Your saved games could not be read because their data is invalid.");
  }
  if (!Array.isArray(quizzes) ||
      quizzes.some(quiz => !quiz || typeof quiz.id !== "string" ||
        typeof quiz.quizName !== "string" || !Array.isArray(quiz.questions) ||
        quiz.questions.some(question => !question || typeof question !== "object"))) {
    throw new Error("Your saved games have an unsupported format.");
  }
  return quizzes;
}

function writeSavedQuizzes(quizzes) {
  try {
    localStorage.setItem(savedQuizzesKey, JSON.stringify(quizzes));
  } catch (error) {
    if (error instanceof DOMException && error.name === "QuotaExceededError")
      throw new Error("This browser is out of storage space. Remove unused site data and try again.");
    throw new Error("Your browser could not save this game.");
  }
}

function renderMyGames() {
  stopPolling();
  setTheme();
  setNav("my-games");
  app.innerHTML = `
    <div class="content-heading library-header">
      <div>
        <p class="eyebrow"><span class="eyebrow-mark">✦</span> Your quiz studio</p>
        <h1>Your games.</h1>
        <p>Saved quizzes are ready to edit or host again. They stay in this browser on this device.</p>
      </div>
      <a class="primary-btn" href="/create" data-page="create" data-app-link>Create a game <span aria-hidden="true">→</span></a>
    </div>
    <div id="quiz-library" class="library-grid"></div>`;

  const grid = document.getElementById("quiz-library");
  try {
    const quizzes = readSavedQuizzes().sort((left, right) =>
      Date.parse(right.updatedAt || "") - Date.parse(left.updatedAt || ""));
    grid.innerHTML = quizzes.length
      ? quizzes.map(quiz => {
        const theme = themes.find(candidate => candidate.id === quiz.theme) || themes[0];
        return `<article class="library-card">
          <div class="library-card-accent" style="--card-accent:${theme.color}"></div>
          <div class="library-card-content">
            <h2>${escapeHtml(quiz.quizName)}</h2>
            <p>${escapeHtml(quiz.description || "A quiz, ready for game night.")}</p>
            <div class="library-card-meta"><span>${quiz.questions.length} questions</span><span>${theme.name} theme</span></div>
            <div class="library-card-actions">
              <button class="primary-btn" data-action="host-saved" data-id="${escapeHtml(quiz.id)}">Host</button>
              <button class="secondary-btn" data-action="edit-saved" data-id="${escapeHtml(quiz.id)}">Edit</button>
              <button class="quiet-btn" data-action="delete-saved" data-id="${escapeHtml(quiz.id)}">Delete</button>
            </div>
          </div>
        </article>`;
      }).join("")
      : `<div class="library-empty">Your game shelf is empty. Create a quiz and choose <strong>Save to My Games</strong> to keep it here.</div>`;
  } catch (error) {
    grid.innerHTML = `<div class="library-empty">${escapeHtml(error.message)}</div>`;
  }
}

function syncQuestionsFromForm() {
  const cards = [...document.querySelectorAll(".question-editor")];
  if (!cards.length) return;
  questions = cards.map((card, index) => {
    const existing = questions[index] || newQuestion();
    const type = card.querySelector(".question-type-select").value;
    const choiceFields = [...card.querySelectorAll(".answer-choice-field")];
    const acceptedFields = [...card.querySelectorAll(".accepted-answer-field")];
    const selected = card.querySelector('input[type="radio"]:checked');
    const answerPointFields = [...card.querySelectorAll(".answer-point-field")];
    return {
      prompt: card.querySelector(".question-prompt").value,
      type,
      options: choiceFields.length ? choiceFields.map(input => input.value) : existing.options,
      correctOptionIndex: selected ? Number(selected.value) : existing.correctOptionIndex || 0,
      acceptedAnswers: acceptedFields.length ? acceptedFields.map(input => input.value) : existing.acceptedAnswers,
      answerPoints: answerPointFields.length
        ? answerPointFields.map(input => Number(input.value))
        : existing.answerPoints,
      rarestAnswerScoring: card.querySelector(".rarest-answer-toggle")?.checked || false,
      timeLimitSeconds: Number(card.querySelector(".question-footer .timer-select").value)
    };
  });
}

function drawQuestionCards() {
  const list = document.getElementById("question-list");
  if (!list) return;
  list.innerHTML = questions.map((question, questionIndex) => `
    <article class="question-editor" data-question="${questionIndex}">
      <div class="question-editor-head">
        <span class="question-editor-title">Question ${questionIndex + 1}</span>
        ${questions.length > 1 ? `<button type="button" class="remove-question" data-action="remove-question" data-index="${questionIndex}">Remove</button>` : ""}
      </div>
      <label class="field-label" for="prompt-${questionIndex}">Question</label>
      <textarea id="prompt-${questionIndex}" class="question-prompt" maxlength="240" placeholder="Write something fun to figure out…" required>${escapeHtml(question.prompt)}</textarea>
      <label class="field-label question-type-label" for="question-type-${questionIndex}">Question type
        <select id="question-type-${questionIndex}" class="question-type-select timer-select" aria-label="Question type">
          <option value="MultipleChoice" ${(question.type || "MultipleChoice") === "MultipleChoice" ? "selected" : ""}>Multiple choice</option>
          <option value="Survey" ${question.type === "Survey" ? "selected" : ""}>Survey (no right or wrong answer)</option>
          <option value="TypeAnswer" ${question.type === "TypeAnswer" ? "selected" : ""}>Type the answer</option>
        </select>
      </label>
      ${question.type === "TypeAnswer" ? `
        <div class="answer-type-note">Players type a response. Matching ignores capitalization and surrounding spaces.</div>
        <label class="mode-toggle rarest-answer-toggle-row">
          <input class="rarest-answer-toggle" type="checkbox" ${question.rarestAnswerScoring ? "checked" : ""}>
          <span><strong>Rarest Answer Wins scoring</strong><small>Use each answer’s point value instead of speed points. Values stay hidden until the reveal.</small></span>
        </label>
        <div class="accepted-answers">
          ${(question.acceptedAnswers.length ? question.acceptedAnswers : [""]).map((answer, answerIndex) => `
            <label class="accepted-answer-row ${question.rarestAnswerScoring ? "accepted-answer-scored" : ""}">
              <span class="accepted-answer-label">${answerIndex === 0 ? "Accepted answer" : `Also accept ${answerIndex + 1}`}</span>
              <input class="option-field accepted-answer-field" maxlength="100" placeholder="Type an answer that should count as correct" value="${escapeHtml(answer)}" required>
              ${question.rarestAnswerScoring ? `<span class="accepted-answer-points-label">Points</span><input class="option-field answer-point-field" type="number" min="1" max="1000" value="${Number(question.answerPoints?.[answerIndex] ?? 10)}" aria-label="Points for answer ${answerIndex + 1}" required>` : ""}
              ${question.acceptedAnswers.length > 1 ? `<button type="button" class="remove-answer" data-action="remove-accepted-answer" data-index="${questionIndex}" data-answer-index="${answerIndex}" aria-label="Remove accepted answer">×</button>` : ""}
            </label>`).join("")}
        </div>
        ${question.acceptedAnswers.length < 10 ? `<button type="button" class="quiet-btn add-answer-btn" data-action="add-accepted-answer" data-index="${questionIndex}">＋ Add another accepted answer</button>` : ""}
      ` : `
        <div class="options-heading"><span>${question.type === "Survey" ? "Survey choices" : "Answer choices"}</span><span>${question.type === "Survey" ? "All responses are valid" : "Mark the correct one"}</span></div>
        ${question.type === "Survey" ? `<p class="survey-builder-note">No points are awarded. You’ll see each player’s choice and name after the timer ends.</p>` : ""}
        <div class="options-grid">
          ${question.options.map((option, optionIndex) => `
            <label class="option-row ${question.type === "Survey" ? "survey-choice-row" : ""}">
              ${question.type === "Survey" ? "" : `<input class="correct-radio" type="radio" name="correct-${questionIndex}" value="${optionIndex}" ${optionIndex === question.correctOptionIndex ? "checked" : ""} aria-label="Mark answer ${answerLetters[optionIndex]} as correct">`}
              <input class="option-field answer-choice-field" maxlength="100" placeholder="${answerLetters[optionIndex]}. Answer choice" value="${escapeHtml(option)}" required>
            </label>`).join("")}
        </div>
        ${question.options.length < 4 ? `<button type="button" class="quiet-btn add-answer-btn" data-action="add-option" data-index="${questionIndex}">＋ Add choice</button>` : ""}
      `}
      <div class="question-footer">
        <span class="question-type-caption">${question.type === "Survey" ? "Survey answers are gathered without scoring." : question.type === "TypeAnswer" ? question.rarestAnswerScoring ? "Each accepted answer awards its configured points." : "Correct answers earn points; matching ignores case." : "Correct answers earn points, with a speed bonus."}</span>
        <label class="field-label" style="display:flex;align-items:center;gap:8px;margin:0">Timer
          <select class="timer-select" aria-label="Question timer">
            ${[10, 15, 20, 30, 45, 60].map(seconds => `<option value="${seconds}" ${seconds === question.timeLimitSeconds ? "selected" : ""}>${seconds} sec</option>`).join("")}
          </select>
        </label>
      </div>
    </article>`).join("");
}

function renderUsername(pin, gameType = "Quiz") {
  stopPolling();
  setTheme();
  setNav("join", "username");
  app.innerHTML = `
    <div class="username-card join-card">
      <span class="card-kicker">PIN ${escapeHtml(pin)} is ready</span>
      <h2>What should we call you?</h2>
      <p>${gameType === "Quiz" ? "Pick a name your friends will recognize on the scoreboard." : `You're joining a ${gameType} room. Pick a name your friends will recognize.`}</p>
      <form data-form="username" data-game-type="${gameType}">
        <label class="field-label" for="username">Your nickname</label>
        <input id="username" class="text-field" name="username" maxlength="20" placeholder="e.g. Quiz Wizard" autocomplete="nickname" required>
        <button class="primary-btn" type="submit">Join the lobby <span aria-hidden="true">→</span></button>
      </form>
      <button class="quiet-btn" data-action="back-to-join">← Use a different PIN</button>
    </div>`;
  document.getElementById("username").focus();
}

function gameWinners(players) {
  if (!players.length || players[0].score <= 0) return [];
  return players.filter(player => player.score === players[0].score);
}

function renderWinnerAnnouncement(players, username = null, animate = false) {
  const winners = gameWinners(players);
  if (!players.length || !winners.length) {
    return `<section class="winner-stage ${animate ? "winner-stage-enter" : ""}" aria-live="polite">
      <div class="winner-crown" aria-hidden="true">✦</div>
      <p class="winner-kicker">Thanks for playing!</p>
      <h2 class="winner-names">What a great game</h2>
      <p class="winner-message">${username ? `${escapeHtml(username)}, thanks for taking part.` : "No points this time — there’s always the next round."}</p>
    </section>`;
  }
  const isTie = winners.length > 1;
  const playerWon = username !== null &&
    winners.some(winner => winner.username.toLocaleLowerCase() === username.toLocaleLowerCase());
  const headline = isTie ? "It's a tie!" : "And the winner is…";
  const personalMessage = username === null
    ? "What a game. Thanks for playing!"
    : playerWon
      ? "You took the top spot. Fantastic playing!"
      : `You scored ${players.find(player => player.username.toLocaleLowerCase() === username.toLocaleLowerCase())?.score.toLocaleString() || 0} points. Great game!`;
  return `
    <section class="winner-stage ${animate ? "winner-stage-enter" : ""}" aria-live="polite">
      ${animate ? `<div class="winner-confetti" aria-hidden="true">${Array.from({ length: 14 }, () => "<i></i>").join("")}</div>` : ""}
      <div class="winner-crown" aria-hidden="true">${isTie ? "✦" : "♛"}</div>
      <p class="winner-kicker">${escapeHtml(headline)}</p>
      <h2 class="winner-names">${winners.map(winner => escapeHtml(winner.username)).join(" &amp; ")}</h2>
      <strong class="winner-score">${winners[0].score.toLocaleString()} <span>POINTS</span></strong>
      <p class="winner-message">${escapeHtml(personalMessage)}</p>
    </section>`;
}

function renderLeaderboard(players, showRoundPoints = false, animateScores = false) {
  if (!players.length) return `<div class="empty-state">Your players will show up here.</div>`;
  let previousScore = null;
  let previousRank = 0;
  const rows = players.map((player, index) => {
    const rank = player.score === previousScore ? previousRank : index + 1;
    previousScore = player.score;
    previousRank = rank;
    const roundPoints = showRoundPoints && player.lastAnswerPoints !== null
      ? `<span class="round-points">${player.lastAnswerPoints > 0 ? "+" : ""}${player.lastAnswerPoints.toLocaleString()} this round</span>`
      : "";
    return `<li class="score-row ${rank === 1 ? "score-row-leader" : ""} ${animateScores && player.lastAnswerPoints !== null ? "score-row-update" : ""}">
      <span class="score-player"><span class="score-rank">${rank === 1 ? "★" : rank}</span><span class="score-name">${escapeHtml(player.username)}</span>${roundPoints}</span>
      <strong>${player.score.toLocaleString()} <span>pts</span></strong>
    </li>`;
  }).join("");
  return `<ol class="score-list" aria-label="Leaderboard">${rows}</ol>`;
}

function renderRoundSummary(players, animate = false, question = null) {
  const answered = players.filter(player => player.lastAnswerPoints !== null).length;
  const correct = players.filter(player => player.lastAnswerPoints > 0).length;
  const points = players.reduce((total, player) => total + (player.lastAnswerPoints || 0), 0);
  return `<div class="round-summary ${animate ? "round-summary-enter" : ""}" aria-live="polite">
    <div><strong>${correct}</strong><span>correct</span></div>
    <div><strong>${answered}/${players.length}</strong><span>answered</span></div>
    <div><strong>+${points.toLocaleString()}</strong><span>points this round</span></div>
  </div><p class="scoring-note">${question?.rarestAnswerScoring
    ? "Typed answers award their authored point values; no speed bonus is added."
    : "Correct answers earn 500 points, plus up to 500 bonus points for speed."}</p>`;
}

function renderTypedAnswerKey(question) {
  const answers = question?.acceptedAnswers || [];
  if (!answers.length) return "";
  return `<section class="typed-answer-key" aria-label="Accepted answers">
    <strong>${question.rarestAnswerScoring ? "Answer values" : "Accepted answers"}</strong>
    <div>${answers.map((answer, index) => `<span><b>${escapeHtml(answer)}</b>${question.rarestAnswerScoring ? `<small>${Number(question.answerPoints?.[index] || 0)} pts</small>` : ""}</span>`).join("")}</div>
  </section>`;
}

function renderSurveyResults(question, responses) {
  const answers = responses || [];
  return `<section class="survey-results" aria-live="polite">
    <h3>Survey results <span>${answers.length} ${answers.length === 1 ? "response" : "responses"}</span></h3>
    ${question.options.map((option, index) => {
      const selectedBy = answers.filter(response => response.optionIndex === index);
      return `<div class="survey-result-row">
        <div class="survey-result-heading"><strong>${escapeHtml(option)}</strong><span>${selectedBy.length}</span></div>
        <div class="survey-result-bar"><span style="width:${answers.length ? selectedBy.length / answers.length * 100 : 0}%"></span></div>
        <p>${selectedBy.length ? selectedBy.map(response => escapeHtml(response.username)).join(", ") : "No responses yet"}</p>
      </div>`;
    }).join("")}
  </section>`;
}

function renderHostPlayerControls(snapshot) {
  const players = snapshot.players || [];
  if (!players.length) return "";
  return `<details class="host-player-controls">
    <summary>Players <span>${players.length}</span></summary>
    <div class="host-player-menu">
      <strong>Manage players</strong>
      ${players.map(player => `<div class="host-player-row">
        <span>${escapeHtml(player.username)}</span>
        <button class="host-player-kick" data-action="kick-player" data-username="${escapeHtml(player.username)}">Kick</button>
      </div>`).join("")}
    </div>
  </details>`;
}

function renderHost(snapshot, transition) {
  const host = readSession("paradox-host");
  if (!host) return renderJoin();
  setTheme(snapshot.theme);
  setNav("");
  const lobby = snapshot.status === "Lobby";
  const finished = snapshot.status === "Finished";
  const players = snapshot.players || [];
  const questionType = snapshot.currentQuestion?.type || "MultipleChoice";
  const scoreList = renderLeaderboard(players, snapshot.status === "Reveal" || finished, transition?.type === "reveal");
  app.classList.remove("board-game-page");
  app.innerHTML = `
    <section class="game-layout">
      <div class="game-header">
        <h1>${escapeHtml(finished ? "That’s a wrap!" : snapshot.quizName)}</h1>
        <div class="game-header-actions">
          <div class="game-pin"><span>JOIN PIN</span><strong>${escapeHtml(snapshot.pin)}</strong></div>
          ${renderHostPlayerControls(snapshot)}
        </div>
      </div>
      ${lobby ? `
        <div class="lobby-layout">
          <section class="waiting-panel">
            <div class="game-meta"><span>THE LOBBY</span><strong>${snapshot.playerCount} ${snapshot.playerCount === 1 ? "player" : "players"}</strong></div>
            <h2 style="margin-top:22px">The room is open.</h2>
            <p>${escapeHtml(snapshot.description || "Share the PIN with your crew. When everyone’s in, start the quiz.")}</p>
            <div class="player-roster">${players.length ? players.map(player => `<div class="roster-item"><span class="roster-avatar">${escapeHtml(player.username.slice(0, 1).toUpperCase())}</span><span>${escapeHtml(player.username)}</span></div>`).join("") : `<div class="empty-state">Waiting for the first player to join…</div>`}</div>
          </section>
          <aside class="host-actions">
            <div class="waiting-panel room-code"><span class="code-label">Your game PIN</span><strong class="big-code">${escapeHtml(snapshot.pin)}</strong><span class="copy-note">Share this code so players can join.</span><button class="secondary-btn" data-action="copy-invite" style="margin-top:13px;width:100%">Copy player website</button></div>
            <button class="primary-btn" data-action="start" ${snapshot.playerCount === 0 ? "disabled" : ""}>Start the quiz <span aria-hidden="true">→</span></button>
            <button class="quiet-btn" data-action="leave">← Back to Paradox</button>
          </aside>
        </div>
      ` : finished ? `
        <div class="game-panel">
          ${renderWinnerAnnouncement(players, null, transition?.type === "finish")}
          <h2 class="leaderboard-heading">Final leaderboard</h2>${scoreList}
          <div style="display:flex;justify-content:center;margin-top:22px"><button class="primary-btn" data-action="new-quiz">Create another quiz</button></div>
        </div>
      ` : `
        <div class="game-panel">
          <div class="game-meta"><span>${snapshot.status === "Reveal" ? "ANSWER REVEAL" : `QUESTION ${snapshot.questionNumber} OF ${snapshot.questionCount}`}</span><strong class="question-clock">${snapshot.status === "Question" ? `${secondsLeft(snapshot.endsAtUtc)} sec` : `${snapshot.playerCount} playing`}</strong></div>
          <div class="timer-track"><div class="timer-fill" style="width:${timerPercent(snapshot)}%"></div></div>
          <h2 class="game-question ${transition?.type === "question" ? "question-enter" : ""}">${escapeHtml(snapshot.currentQuestion?.prompt)}</h2>
          ${questionType === "TypeAnswer"
            ? `<div class="host-question-note">Players type their answer. Accepted spellings count as correct.${snapshot.currentQuestion?.rarestAnswerScoring ? " Rarest Answer Wins values are revealed after the timer." : ""}</div>`
            : `<div class="answer-grid">${(snapshot.currentQuestion?.options || []).map((option, index) => `<div class="answer-card ${snapshot.status === "Reveal" && questionType === "MultipleChoice" ? index === snapshot.correctOptionIndex ? "is-correct" : "is-wrong" : ""}"><span class="answer-symbol">${answerLetters[index]}</span><span>${escapeHtml(option)}</span></div>`).join("")}</div>`}
          ${snapshot.status === "Reveal"
            ? questionType === "Survey"
              ? renderSurveyResults(snapshot.currentQuestion, snapshot.surveyResponses)
              : `${renderRoundSummary(players, transition?.type === "reveal", snapshot.currentQuestion)}${questionType === "MultipleChoice"
                ? `<div class="reveal-banner">Correct answer: <strong>${escapeHtml(snapshot.currentQuestion?.options[snapshot.correctOptionIndex] || "")}</strong></div>`
                : renderTypedAnswerKey(snapshot.currentQuestion)}`
            : `<p class="answer-status">${players.filter(player => player.lastAnswerPoints !== null).length} of ${snapshot.playerCount} answered${questionType === "Survey" ? " · survey answers are not scored" : ""}</p>`}
          ${snapshot.status === "Reveal" ? `<div style="display:flex;justify-content:center;margin:20px 0 27px"><button class="primary-btn" data-action="next">${snapshot.questionNumber >= snapshot.questionCount ? "See final scores" : "Next question"} <span aria-hidden="true">→</span></button></div>` : ""}
          <div class="aside-divider"></div><h3 class="leaderboard-heading">${snapshot.status === "Reveal" ? "Updated leaderboard" : "Live leaderboard"}</h3>${scoreList}
        </div>
      `}
    </section>`;
}

function renderPlayer(snapshot, transition) {
  const player = readSession("paradox-player");
  if (!player) return renderJoin();
  setTheme(snapshot.theme);
  setNav("");
  const lobby = snapshot.status === "Lobby";
  const finished = snapshot.status === "Finished";
  const players = snapshot.players || [];
  const playerScore = players.find(entry =>
    entry.username.toLocaleLowerCase() === player.username.toLocaleLowerCase());
  const questionType = snapshot.currentQuestion?.type || "MultipleChoice";
  const hasSubmittedAnswer = snapshot.myAnswerIndex !== null || snapshot.myAnswerText !== null;
  const answerCorrect = questionType === "MultipleChoice"
    ? snapshot.myAnswerIndex === snapshot.correctOptionIndex
    : questionType === "TypeAnswer" && (playerScore?.lastAnswerPoints || 0) > 0;
  const scoreList = renderLeaderboard(players, snapshot.status === "Reveal" || finished, transition?.type === "reveal");
  app.classList.remove("board-game-page");
  app.innerHTML = `
    <section class="game-layout">
      <div class="game-header">
        <h1>${escapeHtml(snapshot.quizName)}</h1>
        <div class="game-header-actions">
          <div class="game-pin"><span>YOU’RE IN</span><strong>${escapeHtml(player.username)}</strong></div>
          <button class="quiet-btn game-leave-btn" data-action="leave">Leave game</button>
        </div>
      </div>
      ${lobby ? `
        <div class="waiting-panel" style="text-align:center;padding:56px 25px">
          <span class="eyebrow">✦ You made it</span><h2 style="font-size:28px">You’re in the lobby, ${escapeHtml(player.username)}.</h2>
          <p>Keep this page open. Your host will start the first question soon.</p>
          <div class="avatar-stack" style="justify-content:center;margin:22px">${players.map(entry => `<span class="avatar" title="${escapeHtml(entry.username)}">${escapeHtml(entry.username.slice(0, 1).toUpperCase())}</span>`).join("")}</div>
          <span style="color:var(--dim);font-size:11px">${snapshot.playerCount} players in the room</span>
        </div>
      ` : finished ? `
        <div class="game-panel">
          ${renderWinnerAnnouncement(players, player.username, transition?.type === "finish")}
          <h2 class="leaderboard-heading">Final leaderboard</h2>${scoreList}
          <div style="display:flex;justify-content:center;margin-top:24px"><button class="secondary-btn" data-action="leave">Back to Paradox</button></div>
        </div>
      ` : `
        <div class="game-panel">
          <div class="game-meta"><span>${snapshot.status === "Reveal" ? "ANSWER REVEAL" : `QUESTION ${snapshot.questionNumber} OF ${snapshot.questionCount}`}</span><strong class="question-clock">${snapshot.status === "Question" ? `${secondsLeft(snapshot.endsAtUtc)} sec` : "SCORES"}</strong></div>
          <div class="timer-track"><div class="timer-fill" style="width:${timerPercent(snapshot)}%"></div></div>
          <h2 class="game-question ${transition?.type === "question" ? "question-enter" : ""}">${escapeHtml(snapshot.currentQuestion?.prompt)}</h2>
          ${questionType === "TypeAnswer"
            ? snapshot.status === "Reveal"
              ? `<div class="typed-answer-display"><span>Your answer</span><strong>${escapeHtml(snapshot.myAnswerText || "No answer submitted")}</strong></div>`
              : `<form class="type-answer-form" data-form="answer-text">
                  <label class="field-label" for="typed-answer">Type your answer</label>
                  <div class="type-answer-controls">
                    <input id="typed-answer" class="text-field" name="answerText" maxlength="100" placeholder="Your answer…" value="${escapeHtml(snapshot.myAnswerText || "")}" ${hasSubmittedAnswer ? "disabled" : ""} required>
                    <button class="primary-btn" type="submit" ${hasSubmittedAnswer ? "disabled" : ""}>${hasSubmittedAnswer ? "Submitted" : "Submit answer"} <span aria-hidden="true">→</span></button>
                  </div>
                </form>`
            : `<div class="answer-grid">${(snapshot.currentQuestion?.options || []).map((option, index) => {
              const selected = snapshot.myAnswerIndex === index;
              const correct = snapshot.status === "Reveal" && questionType === "MultipleChoice" && index === snapshot.correctOptionIndex;
              const wrong = snapshot.status === "Reveal" && questionType === "MultipleChoice" && selected && !correct;
              return `<button class="answer-card ${selected ? "selected" : ""} ${selected && transition?.type === "answer" ? "answer-submit-enter" : ""} ${correct ? "is-correct" : ""} ${wrong ? "is-wrong" : ""}" data-action="answer" data-index="${index}" ${snapshot.status !== "Question" || hasSubmittedAnswer ? "disabled" : ""}><span class="answer-symbol">${correct ? "✓" : wrong ? "×" : answerLetters[index]}</span><span>${escapeHtml(option)}</span>${selected && snapshot.status === "Question" ? `<span class="answer-locked-label">LOCKED IN</span>` : ""}</button>`;
            }).join("")}</div>`}
          ${snapshot.status === "Reveal" && questionType === "TypeAnswer" ? renderTypedAnswerKey(snapshot.currentQuestion) : ""}
          ${snapshot.status === "Reveal" && questionType === "Survey"
            ? `<div class="survey-player-result" role="status"><strong>${snapshot.myAnswerIndex !== null ? "Thanks for sharing!" : "Time’s up!"}</strong><span>${snapshot.myAnswerIndex !== null ? `Your response was recorded: ${escapeHtml(snapshot.currentQuestion?.options[snapshot.myAnswerIndex] || "")}.` : "No response was recorded before the timer ended."} Survey answers don't affect scores.</span></div>`
            : snapshot.status === "Reveal"
              ? `<div class="answer-result ${answerCorrect ? "answer-result-correct" : "answer-result-wrong"} ${transition?.type === "reveal" ? "answer-result-enter" : ""}" role="status">
                  <span class="answer-result-icon" aria-hidden="true">${questionType === "MultipleChoice" ? snapshot.myAnswerIndex === snapshot.correctOptionIndex ? "✓" : snapshot.myAnswerIndex === null ? "…" : "×" : (playerScore?.lastAnswerPoints || 0) > 0 ? "✓" : snapshot.myAnswerText === null ? "…" : "×"}</span>
                  <div><strong>${answerCorrect ? "That’s correct!" : hasSubmittedAnswer ? "Not quite this time." : "Time’s up."}</strong><span>${answerCorrect ? `You earned ${playerScore?.lastAnswerPoints?.toLocaleString() || 0} points.` : "Get ready for the next one."}</span></div>
                </div>`
              : `<p class="answer-status">${hasSubmittedAnswer ? "Answer locked in. Nice one!" : "Choose an answer before the timer ends."}</p>`}
          <h3 class="leaderboard-heading">Leaderboard</h3>${scoreList}
        </div>
      `}
    </section>`;
}

function renderChessBoard(snapshot) {
  const whiteView = snapshot.myColor !== "Black";
  const board = snapshot.board || [];
  const symbols = {
    K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘", P: "♙",
    k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟"
  };
  const lastSquares = (snapshot.lastMove || "").split("–");
  const squares = [];
  for (let index = 0; index < 64; index++) {
    const row = whiteView ? Math.floor(index / 8) : 7 - Math.floor(index / 8);
    const column = whiteView ? index % 8 : 7 - index % 8;
    const piece = board[row]?.[column] || ".";
    const square = `${String.fromCharCode(97 + column)}${8 - row}`;
    const checkedKing = snapshot.isCheck && piece === (snapshot.turnColor === "White" ? "K" : "k");
    const colorClass = (row + column) % 2 === 0 ? "chess-square-light" : "chess-square-dark";
    const pieceClass = piece === piece.toUpperCase() ? "chess-piece-white" : "chess-piece-black";
    const isArrivalSquare = lastSquares[1] === square;
    const canSelect = snapshot.status === "Playing" && snapshot.isMyTurn;
    squares.push(`<button type="button" class="chess-square ${colorClass} ${selectedChessSquare === square ? "chess-square-selected" : ""} ${lastSquares.includes(square) ? "chess-square-last-move" : ""} ${checkedKing ? "chess-square-check" : ""} ${isArrivalSquare ? "chess-square-piece-arrival" : ""}" data-action="chess-square" data-square="${square}" data-piece="${piece}" aria-label="${square}${piece === "." ? "" : ` ${symbols[piece]}`}" ${canSelect ? "" : "disabled"}>${piece === "." ? "" : `<span class="chess-piece ${pieceClass}"><span class="chess-piece-glyph">${symbols[piece]}</span></span>`}<span class="chess-coordinate">${square}</span></button>`);
  }
  return `<div class="chess-table-scene"><div class="chess-board-frame"><div class="chess-board" role="grid" aria-label="Three-dimensional Chess board">${squares.join("")}</div></div></div>`;
}

function renderChessStage(snapshot) {
  return `<div class="table-3d-stage chess-3d-stage" data-table-3d-scene="chess">
    <div class="table-3d-loading" role="status">Preparing the chess table…</div>
    <div class="table-3d-fallback" hidden>${renderChessBoard(snapshot)}</div>
    <p class="table-3d-error" role="status" hidden></p>
    <span class="table-3d-hint">Drag to orbit · Scroll to zoom · Click a piece, then a square</span>
  </div>`;
}

function clearActiveTableScene() {
  tableSceneGeneration++;
  activeTableScene?.dispose();
  activeTableScene = null;
}

async function mountTableScene(stage, snapshot, previousSnapshot) {
  const generation = tableSceneGeneration;
  const loading = stage.querySelector(".table-3d-loading");
  const fallback = stage.querySelector(".table-3d-fallback");
  const errorMessage = stage.querySelector(".table-3d-error");
  try {
    tableSceneImport ||= import("./table-games-3d.bundle.js?v=webgl-2");
    const sceneModule = await tableSceneImport;
    if (generation !== tableSceneGeneration || !stage.isConnected) return;
    activeTableScene = snapshot.gameType === "Chess"
      ? sceneModule.mountChessScene(
        stage,
        snapshot,
        previousSnapshot,
        (square, piece) => { void handleChessSquare(square, piece); })
      : sceneModule.mountDreidelScene(stage, snapshot);
    loading?.remove();
  } catch (error) {
    if (generation !== tableSceneGeneration || !stage.isConnected) return;
    console.error("Could not start the 3D table scene.", error);
    tableSceneImport = null;
    loading?.remove();
    fallback.hidden = false;
    errorMessage.textContent = snapshot.gameType === "Chess"
      ? "The 3D board is unavailable. Use the playable board below."
      : "The 3D table is unavailable on this device. You can still play.";
    errorMessage.hidden = false;
    stage.classList.add("table-3d-failed");
    if (snapshot.gameType === "Chess") {
      fallback.querySelectorAll("[data-action='chess-square']").forEach(button => {
        button.disabled = snapshot.status !== "Playing" || !snapshot.isMyTurn;
      });
    }
  }
}

async function handleChessSquare(square, piece) {
  const room = readSession("paradox-table-player");
  if (!room || chessMoveInProgress) return;
  const ownPiece = piece !== "." &&
    (room.color === "Black" ? piece === piece.toLowerCase() : piece === piece.toUpperCase());
  if (!selectedChessSquare || ownPiece) {
    selectedChessSquare = ownPiece ? square : null;
    activeTableScene?.selectSquare(selectedChessSquare);
    document.querySelectorAll(".chess-square").forEach(button =>
      button.classList.toggle("chess-square-selected", button.dataset.square === selectedChessSquare));
    return;
  }
  const from = selectedChessSquare;
  const fromSquare = document.querySelector(`[data-square="${from}"]`);
  const promoting = fromSquare?.dataset.piece?.toLowerCase() === "p" &&
    (square.endsWith("1") || square.endsWith("8"));
  let promotion;
  if (promoting) {
    const choice = window.prompt("Promote your pawn to queen, rook, bishop, or knight (q/r/b/n):", "q");
    promotion = ["q", "r", "b", "n"].includes(choice?.trim().toLowerCase())
      ? choice.trim().toLowerCase()
      : "q";
  }
  selectedChessSquare = null;
  activeTableScene?.selectSquare(null);
  chessMoveInProgress = true;
  activeTableScene?.setInteractive(false);
  try {
    await post(`/api/table-games/${encodeURIComponent(room.pin)}/moves`,
      { from, to: square, promotion },
      { "X-Player-Id": room.playerId });
  } catch (error) {
    notify(error.message);
  } finally {
    chessMoveInProgress = false;
    activeTableScene?.setInteractive(
      currentTableSnapshot?.status === "Playing" && currentTableSnapshot?.isMyTurn);
  }
  await refreshRoom();
}

function renderTableGame(snapshot, room) {
  const previousSnapshot = currentTableSnapshot?.pin === snapshot.pin ? currentTableSnapshot : null;
  clearActiveTableScene();
  currentTableSnapshot = snapshot;
  document.body.classList.add("v2-mode");
  setTheme();
  setNav("", "table-game");
  const chess = snapshot.gameType === "Chess";
  const title = chess ? "Chess" : "Dreidel";
  const lobby = snapshot.status === "Lobby";
  const finished = snapshot.status === "Finished";
  const players = snapshot.players || [];
  const isHost = snapshot.isHost;
  const roster = players.map(player =>
    `<div class="table-player-row">
      <span class="table-player-name"><span class="roster-avatar">${escapeHtml(player.username.slice(0, 1).toUpperCase())}</span>${escapeHtml(player.username)}${player.isHost ? ` <small>HOST</small>` : ""}</span>
      ${chess ? `<span class="chess-color-tag">${escapeHtml(player.color || "")}</span>` : `<span class="dreidel-token-count">🪙 ${player.tokens}</span>`}
    </div>`).join("");
  app.innerHTML = `
    <section class="table-game-page">
      <header class="table-game-header">
        <div><p class="eyebrow"><span class="eyebrow-mark">✦</span> Online game · Playing as ${escapeHtml(room.username || "Player")}</p><h1>${title}</h1></div>
        <div class="table-game-header-actions">
          <div class="game-pin"><span>ROOM PIN</span><strong>${escapeHtml(snapshot.pin)}</strong></div>
          <button class="quiet-btn" data-action="leave-table-game">Leave game</button>
        </div>
      </header>
      ${lobby ? `
        <div class="table-lobby-layout">
          <section class="table-game-panel">
            <span class="card-kicker">THE LOBBY · ${players.length} ${players.length === 1 ? "PLAYER" : "PLAYERS"}</span>
            <h2>Room ${escapeHtml(snapshot.pin)} is ready.</h2>
            <p>${isHost ? "You’re in as a player. Share the PIN with your friends, then start when they join." : "You’ve joined the room. Keep this page open while the host gets everyone ready."}</p>
            <div class="table-player-list">${roster}</div>
          </section>
          <aside class="table-game-panel table-room-card">
            <span class="card-kicker">SHARE WITH YOUR CREW</span>
            <strong class="table-room-pin">${escapeHtml(snapshot.pin)}</strong>
            <p>${chess ? `Chess is head-to-head: ${players.length} of 2 seats filled.` : "Dreidel supports up to 12 players."} Everyone joins with the PIN on the home page.</p>
            <button class="secondary-btn" data-action="copy-table-invite">Copy game link</button>
            ${isHost ? `<button class="primary-btn" data-action="start-table-game" ${players.length < 2 ? "disabled" : ""}>Start ${title} <span aria-hidden="true">→</span></button>` : ""}
          </aside>
        </div>
      ` : finished ? `
        <section class="table-game-panel table-game-finished">
          <div class="game-finished-mark" aria-hidden="true">${snapshot.winner ? "♛" : "✦"}</div>
          <p class="eyebrow">${snapshot.winner ? "GAME OVER" : "DRAW GAME"}</p>
          <h2>${escapeHtml(snapshot.result || "The game has finished.")}</h2>
          ${chess ? renderChessStage(snapshot) : `<div class="dreidel-final-roster">${roster}</div>`}
          <button class="primary-btn" data-action="leave-table-game">Back to Paradox</button>
        </section>
      ` : chess ? `
        <div class="chess-layout">
          <section class="table-game-panel chess-play-panel">
            <div class="chess-turn-banner ${snapshot.isCheck ? "chess-check-banner" : ""}">
              <span>${snapshot.isCheck ? "CHECK!" : `${escapeHtml(snapshot.turnColor)} to move`}</span>
              <strong>${snapshot.isMyTurn ? "Your move" : "Waiting for your opponent"}</strong>
            </div>
            ${renderChessStage(snapshot)}
            <p class="chess-last-move">${snapshot.lastMove ? `Last move: ${escapeHtml(snapshot.lastMove)}` : "White moves first."}</p>
          </section>
          <aside class="table-game-panel chess-side-panel">
            <span class="card-kicker">MATCH DETAILS</span>
            <div class="table-player-list">${roster}</div>
            <p class="chess-player-note">You are playing ${escapeHtml(snapshot.myColor || "Chess")}.</p>
            <p class="table-rules-note">Standard Chess rules apply, including castling, en passant, and queen promotion. Checkmate, stalemate, threefold repetition, the fifty-move rule, and insufficient material are recognized.</p>
          </aside>
        </div>
      ` : `
        <div class="dreidel-layout">
          <section class="table-game-panel dreidel-play-panel">
            <span class="card-kicker">THE POT</span>
            <div class="table-3d-stage dreidel-3d-stage" data-table-3d-scene="dreidel" aria-label="Three-dimensional dreidel game table">
              <div class="table-3d-loading" role="status">Preparing the dreidel table…</div>
              <div class="table-3d-fallback" hidden>3D is unavailable on this device.</div>
              <p class="table-3d-error" role="status" hidden></p>
              <span class="table-3d-hint">Drag to orbit · Scroll to zoom</span>
            </div>
            <div class="dreidel-pot" aria-live="polite">
              <span class="dreidel-coin-stack" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
              <strong>${snapshot.pot}</strong>
              <small>${snapshot.pot === 1 ? "token" : "tokens"} in the pot</small>
            </div>
            <div class="dreidel-turn">
              <p>${snapshot.isMyTurn ? "It’s your turn!" : `${escapeHtml(snapshot.currentTurnPlayer || "A player")} is spinning`}</p>
              ${snapshot.lastSpin ? `<div class="dreidel-last-spin"><span class="dreidel-spin-icon" aria-hidden="true">ס</span><strong>${escapeHtml(snapshot.lastSpin)}</strong><small>${dreidelMeaning(snapshot.lastSpin)}</small></div>` : `<p class="table-rules-note">Spin the dreidel when it’s your turn. The result is random and the pot updates for everyone.</p>`}
            </div>
            <button class="primary-btn dreidel-spin-button" data-action="spin-dreidel" ${snapshot.isMyTurn ? "" : "disabled"}>${snapshot.isMyTurn ? "Spin the dreidel" : "Wait for your turn"} <span aria-hidden="true">↻</span></button>
            <p class="dreidel-last-move">${snapshot.lastSpin ? `${escapeHtml(snapshot.lastSpinBy || "A player")} spun ${escapeHtml(snapshot.lastSpin)}.` : "Everyone puts one token in to start."}</p>
          </section>
          <aside class="table-game-panel dreidel-side-panel">
            <span class="card-kicker">PLAYERS · ${players.length}</span>
            <div class="table-player-list">${roster}</div>
            <div class="dreidel-rules">
              <strong>How to play</strong>
              <span><b>נ Nun</b> — take nothing</span>
              <span><b>ג Gimel</b> — take the whole pot</span>
              <span><b>ה Hey</b> — take half the pot</span>
              <span><b>ש Shin</b> — put one token in</span>
            </div>
          </aside>
        </div>
      `}
    </section>`;

  const stage = app.querySelector("[data-table-3d-scene]");
  if (stage) void mountTableScene(stage, snapshot, previousSnapshot);

  if (lobby || finished || !chess)
    selectedChessSquare = null;
}

function dreidelMeaning(spin) {
  return ({
    Nun: "Take nothing",
    Gimel: "Take the whole pot",
    Hey: "Take half the pot",
    Shin: "Put one token in"
  })[spin] || "";
}

function secondsLeft(endTime) {
  return Math.max(0, Math.ceil((new Date(endTime).getTime() - Date.now()) / 1000));
}

function timerPercent(snapshot) {
  if (snapshot.status !== "Question" || !snapshot.endsAtUtc || !snapshot.currentQuestion) return 0;
  return Math.max(0, Math.min(100,
    (new Date(snapshot.endsAtUtc).getTime() - Date.now()) /
    (snapshot.currentQuestion.timeLimitSeconds * 1000) * 100));
}

function snapshotSignature(snapshot) {
  return JSON.stringify(snapshot);
}

function snapshotTransition(previous, snapshot, mode) {
  if (!previous) return null;
  if (snapshot.status === "Finished" && previous.status !== "Finished") return { type: "finish" };
  if (snapshot.questionNumber !== previous.questionNumber) return { type: "question" };
  if (previous.status === "Question" && snapshot.status === "Reveal") return { type: "reveal" };
  if (mode === "player" && snapshot.status === "Question" &&
      previous.status === "Question" && previous.myAnswerIndex === null &&
      previous.myAnswerText === null &&
      (snapshot.myAnswerIndex !== null || snapshot.myAnswerText !== null))
    return { type: "answer" };
  return null;
}

async function refreshRoom() {
  if (!currentRoom || pollInProgress || dreidelSpinInProgress) return;
  pollInProgress = true;
  const { type, room } = currentRoom;
  try {
    const headers = type === "host"
      ? { "X-Host-Key": room.hostKey }
      : { "X-Player-Id": room.playerId };
    const snapshot = type === "table"
      ? await api(`/api/table-games/${encodeURIComponent(room.pin)}`, { headers })
      : await api(`/api/games/${encodeURIComponent(room.pin)}`, { headers });
    if (type === "table") room.color = snapshot.myColor;
    const signature = snapshotSignature(snapshot);
    if (signature !== lastSnapshotSignature) {
      const transition = type === "table" ? null : snapshotTransition(previousRoomSnapshot, snapshot, type);
      previousRoomSnapshot = snapshot;
      lastSnapshotSignature = signature;
      if (type === "table") {
        room.color = snapshot.myColor;
        renderTableGame(snapshot, room);
      }
      else if (type === "host") renderHost(snapshot, transition);
      else renderPlayer(snapshot, transition);
    }
  } catch (error) {
    if (error.status === 401 && type === "table") {
      sessionStorage.removeItem("paradox-table-player");
      stopPolling();
      navigateTo("/join", true);
      notify("You are no longer in this game.");
    } else if (error.status === 401 && type === "player") {
      sessionStorage.removeItem("paradox-player");
      stopPolling();
      navigateTo("/join", true);
      notify("You are no longer in this game.");
    } else if (error.status === 404) {
      sessionStorage.removeItem(type === "host" ? "paradox-host" : type === "table" ? "paradox-table-player" : "paradox-player");
      stopPolling();
      navigateTo("/join", true);
      notify("That game is no longer available.");
    } else {
      console.error("Could not refresh the game.", error);
    }
  } finally {
    pollInProgress = false;
  }
}

function startPolling(type, room) {
  stopPolling();
  currentRoom = { type, room };
  void refreshRoom();
  pollingTimer = setInterval(() => {
    void refreshRoom();
  }, 900);
}

function restoreSession() {
  const route = routeFor();
  const host = readSession("paradox-host");
  const player = readSession("paradox-player");
  if (route.page === "host" && host?.pin === route.pin) return startPolling("host", host);
  if (route.page === "play" && player?.pin === route.pin) return startPolling("player", player);
  const tablePlayer = readSession("paradox-table-player");
  if (route.page === "table-game" &&
      tablePlayer?.pin === route.pin && tablePlayer.gameType === route.gameType)
    return startPolling("table", tablePlayer);
  renderRoute();
}

window.addEventListener("popstate", () => {
  const player = readSession("paradox-player");
  const route = routeFor();
  if (player && (route.page !== "play" || route.pin !== player.pin)) {
    markPlayerDisconnected(player);
    sessionStorage.removeItem("paradox-player");
    stopPolling();
  }
  const tablePlayer = readSession("paradox-table-player");
  if (tablePlayer && (route.page !== "table-game" || route.pin !== tablePlayer.pin)) {
    void post(`/api/table-games/${encodeURIComponent(tablePlayer.pin)}/leave`,
      { playerId: tablePlayer.playerId }).catch(error =>
      console.error("Could not leave the tabletop game.", error));
    sessionStorage.removeItem("paradox-table-player");
    stopPolling();
  }
  renderRoute();
});

window.addEventListener("pagehide", () => {
  const player = readSession("paradox-player");
  if (player) markPlayerDisconnected(player);
});

document.addEventListener("click", async event => {
  const appLink = event.target.closest("a[data-app-link]");
  if (appLink &&
      event.button === 0 &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey &&
      (!appLink.target || appLink.target === "_self")) {
    event.preventDefault();
    const player = readSession("paradox-player");
    if (player && appLink.pathname.toLowerCase() !== `/play/${player.pin}`.toLowerCase()) {
      try {
        await post(`/api/games/${encodeURIComponent(player.pin)}/players/leave`, { playerId: player.playerId });
      } catch (error) {
        markPlayerDisconnected(player);
        notify(error.message);
      }
      sessionStorage.removeItem("paradox-player");
      stopPolling();
    }
    const tablePlayer = readSession("paradox-table-player");
    const sameTableRoom = appLink.pathname.toLowerCase() ===
      `/games/${tablePlayer?.gameType?.toLowerCase()}/${tablePlayer?.pin}`.toLowerCase();
    if (tablePlayer && !sameTableRoom) {
      try {
        await post(`/api/table-games/${encodeURIComponent(tablePlayer.pin)}/leave`,
          { playerId: tablePlayer.playerId });
      } catch (error) {
        notify(error.message);
        return;
      }
      sessionStorage.removeItem("paradox-table-player");
      stopPolling();
    }
    if (appLink.dataset.page === "create") resetBuilder();
    navigateTo(appLink.pathname);
    return;
  }

  const actionButton = event.target.closest("[data-action]");
  if (!actionButton) return;
  const action = actionButton.dataset.action;

  if (action === "focus-pin") {
    document.getElementById("game-pin")?.focus();
    return;
  }
  if (action === "start-table-game") {
    const room = readSession("paradox-table-player");
    if (!room) return;
    actionButton.disabled = true;
    try {
      await post(`/api/table-games/${encodeURIComponent(room.pin)}/start`, undefined,
        { "X-Player-Id": room.playerId });
      await refreshRoom();
    } catch (error) {
      actionButton.disabled = false;
      notify(error.message);
    }
    return;
  }
  if (action === "spin-dreidel") {
    const room = readSession("paradox-table-player");
    if (!room || dreidelSpinInProgress) return;
    actionButton.disabled = true;
    dreidelSpinInProgress = true;
    activeTableScene?.spin();
    try {
      await Promise.all([
        post(`/api/table-games/${encodeURIComponent(room.pin)}/spin`, undefined,
          { "X-Player-Id": room.playerId }),
        new Promise(resolve => setTimeout(resolve,
          window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1450))
      ]);
    } catch (error) {
      actionButton.disabled = false;
      notify(error.message);
      return;
    } finally {
      dreidelSpinInProgress = false;
    }
    await refreshRoom();
    return;
  }
  if (action === "chess-square") {
    if (actionButton.disabled || chessMoveInProgress) return;
    await handleChessSquare(actionButton.dataset.square, actionButton.dataset.piece);
    return;
  }
  if (action === "copy-table-invite") {
    try {
      const link = `${window.location.origin}/join`;
      await navigator.clipboard.writeText(link);
      notify("Join link copied. Share it with the game PIN.");
    } catch {
      notify("Share the home page and game PIN with your friends.");
    }
    return;
  }
  if (action === "leave-table-game") {
    const room = readSession("paradox-table-player");
    if (room) {
      try {
        await post(`/api/table-games/${encodeURIComponent(room.pin)}/leave`,
          { playerId: room.playerId });
      } catch (error) {
        notify(error.message);
        return;
      }
    }
    sessionStorage.removeItem("paradox-table-player");
    selectedChessSquare = null;
    stopPolling();
    navigateTo("/join");
    return;
  }
  if (action === "copy-invite") {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      notify("Player website copied. Share it with the game PIN.");
    } catch {
      notify("Copy the player website from your browser address bar and share it with the game PIN.");
    }
    return;
  }
  if (action === "save-quiz") {
    const form = app.querySelector('form[data-form="create"]');
    if (!form?.reportValidity()) return;
    actionButton.disabled = true;
    try {
      saveCurrentQuiz(form);
      app.querySelector(".save-note").textContent = "Saved in My Games on this device.";
      notify("Game saved to My Games.");
    } catch (error) {
      notify(error.message);
    } finally {
      actionButton.disabled = false;
    }
    return;
  }
  if (action === "host-saved" || action === "edit-saved" || action === "delete-saved") {
    try {
      const quiz = readSavedQuizzes().find(item => item.id === actionButton.dataset.id);
      if (!quiz) throw new Error("That saved game could not be found.");
      if (action === "edit-saved") {
        setPath("/create");
        renderBuilder(quiz);
      } else if (action === "host-saved") {
        actionButton.disabled = true;
        await hostSavedQuiz(quiz);
      } else if (confirm(`Delete "${quiz.quizName}" from My Games?`)) {
        writeSavedQuizzes(readSavedQuizzes().filter(item => item.id !== quiz.id));
        renderMyGames();
        notify("Game deleted from My Games.");
      }
    } catch (error) {
      actionButton.disabled = false;
      notify(error.message);
    }
    return;
  }
  if (action === "add-question") {
    syncQuestionsFromForm();
    if (questions.length >= 60) return notify("A quiz can have up to 60 questions.");
    questions.push(newQuestion());
    drawQuestionCards();
    document.querySelector(`[data-question="${questions.length - 1}"] .question-prompt`)?.focus();
    return;
  }
  if (action === "remove-question") {
    syncQuestionsFromForm();
    questions.splice(Number(actionButton.dataset.index), 1);
    drawQuestionCards();
    return;
  }
  if (action === "add-option") {
    syncQuestionsFromForm();
    const question = questions[Number(actionButton.dataset.index)];
    if (question.options.length < 4) question.options.push("");
    drawQuestionCards();
    return;
  }
  if (action === "add-accepted-answer") {
    syncQuestionsFromForm();
    const question = questions[Number(actionButton.dataset.index)];
    if (question.acceptedAnswers.length < 10) {
      question.acceptedAnswers.push("");
      question.answerPoints.push(10);
    }
    drawQuestionCards();
    return;
  }
  if (action === "remove-accepted-answer") {
    syncQuestionsFromForm();
    const question = questions[Number(actionButton.dataset.index)];
    const answerIndex = Number(actionButton.dataset.answerIndex);
    question.acceptedAnswers.splice(answerIndex, 1);
    question.answerPoints.splice(answerIndex, 1);
    drawQuestionCards();
    return;
  }
  if (action === "back-to-join" || action === "leave") {
    const player = readSession("paradox-player");
    if (player) {
      try {
        await post(`/api/games/${encodeURIComponent(player.pin)}/players/leave`, { playerId: player.playerId });
      } catch (error) {
        notify(error.message);
        return;
      }
    }
    sessionStorage.removeItem("paradox-player");
    sessionStorage.removeItem("paradox-host");
    stopPolling();
    navigateTo("/join");
    return;
  }
  if (action === "kick-player") {
    const room = readSession("paradox-host");
    const username = actionButton.dataset.username;
    if (!room || !username || !confirm(`Kick ${username} out of this game?`)) return;
    actionButton.disabled = true;
    try {
      await post(`/api/games/${encodeURIComponent(room.pin)}/players/kick`, { username }, { "X-Host-Key": room.hostKey });
      await refreshRoom();
    } catch (error) {
      actionButton.disabled = false;
      notify(error.message);
    }
    return;
  }
  if (action === "new-quiz") {
    sessionStorage.removeItem("paradox-host");
    resetBuilder();
    navigateTo("/create");
    return;
  }
  if (action === "start" || action === "next") {
    const room = readSession("paradox-host");
    try {
      await post(`/api/games/${encodeURIComponent(room.pin)}/${action}`, undefined, { "X-Host-Key": room.hostKey });
      await refreshRoom();
    } catch (error) {
      notify(error.message);
    }
    return;
  }
  if (action === "answer") {
    const room = readSession("paradox-player");
    actionButton.disabled = true;
    try {
      await post(`/api/games/${encodeURIComponent(room.pin)}/answers`,
        { optionIndex: Number(actionButton.dataset.index) },
        { "X-Player-Id": room.playerId });
      await refreshRoom();
    } catch (error) {
      actionButton.disabled = false;
      notify(error.message);
    }
  }
});

document.addEventListener("input", event => {
  if (event.target.id === "game-pin")
    event.target.value = event.target.value.replace(/\D/g, "").slice(0, 6);
});

document.addEventListener("change", event => {
  if (event.target.matches('input[name="theme"]')) {
    currentTheme = event.target.value;
    setTheme(currentTheme);
  }
  if (event.target.matches(".question-type-select") || event.target.matches(".rarest-answer-toggle")) {
    syncQuestionsFromForm();
    if (event.target.matches(".rarest-answer-toggle")) {
      const question = questions[Number(event.target.closest(".question-editor").dataset.question)];
      if (question.rarestAnswerScoring)
        question.answerPoints = question.acceptedAnswers.map((_, index) => question.answerPoints[index] || 10);
    }
    drawQuestionCards();
  }
});

function quizPayload(form) {
  syncQuestionsFromForm();
  const data = new FormData(form);
  return {
    quizName: String(data.get("quizName") || "").trim(),
    description: String(data.get("description") || "").trim(),
    theme: data.get("theme")?.toString() || currentTheme,
    questions: questions.map(normalizeSavedQuestion)
  };
}

function saveCurrentQuiz(form) {
  const payload = quizPayload(form);
  const quizzes = readSavedQuizzes();
  const existing = quizzes.find(quiz => quiz.id === savedQuizId);
  if (!existing && quizzes.length >= 100)
    throw new Error("My Games can contain up to 100 saved quizzes.");
  const now = new Date().toISOString();
  const quiz = {
    id: savedQuizId || crypto.randomUUID(),
    ...payload,
    createdAt: existing?.createdAt || now,
    updatedAt: now
  };
  writeSavedQuizzes([quiz, ...quizzes.filter(item => item.id !== quiz.id)]);
  savedQuizId = quiz.id;
  return quiz;
}

async function hostSavedQuiz(quiz) {
  const payload = {
    quizName: quiz.quizName,
    description: quiz.description || "",
    theme: quiz.theme,
    questions: quiz.questions.map(normalizeSavedQuestion)
  };
  await startHostedGame(payload);
}

async function hostQuiz(form) {
  await startHostedGame(quizPayload(form));
}

async function startHostedGame(payload) {
  const created = await post("/api/games", payload);
  sessionStorage.removeItem("paradox-player");
  const room = { pin: created.pin, hostKey: created.hostKey };
  sessionStorage.setItem("paradox-host", JSON.stringify(room));
  setPath(`/host/${room.pin}`);
  startPolling("host", room);
}

async function hostTableGame(gameType, username) {
  const joined = await post("/api/table-games", { gameType, username });
  sessionStorage.removeItem("paradox-player");
  sessionStorage.removeItem("paradox-host");
  const room = {
    pin: joined.pin,
    playerId: joined.playerId,
    username: joined.username,
    gameType: joined.gameType
  };
  sessionStorage.setItem("paradox-table-player", JSON.stringify(room));
  selectedChessSquare = null;
  setPath(`/games/${gameType.toLowerCase()}/${room.pin}`);
  startPolling("table", room);
}

document.addEventListener("submit", async event => {
  const form = event.target.closest("form[data-form]");
  if (!form) return;
  event.preventDefault();

  if (form.dataset.form === "pin") {
    const pin = new FormData(form).get("pin").toString().trim();
    if (!/^\d{6}$/.test(pin)) return notify("Enter the six-digit PIN from your host.");
    try {
      const snapshot = await api(`/api/games/${encodeURIComponent(pin)}`);
      if (snapshot.status !== "Lobby") return notify("This game has already started. Ask your host for a new PIN.");
      renderUsername(pin, "Quiz");
    } catch (error) {
      if (error.status !== 404) {
        notify(error.message);
      } else {
        try {
          const tableGame = await api(`/api/table-games/${encodeURIComponent(pin)}`);
          if (tableGame.status !== "Lobby")
            return notify("This game has already started. Ask the host for another PIN.");
          renderUsername(pin, tableGame.gameType);
        } catch (tableError) {
          notify(tableError.status === 404 ? error.message : tableError.message);
        }
      }
    }
    return;
  }

  if (form.dataset.form === "table-host") {
    const button = form.querySelector('button[type="submit"]');
    const gameType = form.dataset.gameType;
    const username = new FormData(form).get("username")?.toString().trim();
    if (!gameType || !username) return notify("Add your name before hosting a game.");
    button.disabled = true;
    try {
      await hostTableGame(gameType, username);
    } catch (error) {
      button.disabled = false;
      notify(error.message);
    }
    return;
  }

  if (form.dataset.form === "username") {
    const pin = document.querySelector(".card-kicker").textContent.match(/\d{6}/)?.[0];
    if (!pin) return renderJoin();
    const username = new FormData(form).get("username").toString().trim();
    if (!username) return notify("Add a nickname before joining.");
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      if (form.dataset.gameType === "Chess" || form.dataset.gameType === "Dreidel") {
        const joined = await post(`/api/table-games/${encodeURIComponent(pin)}/players`, { username });
        sessionStorage.removeItem("paradox-player");
        sessionStorage.removeItem("paradox-host");
        const room = {
          pin: joined.pin,
          playerId: joined.playerId,
          username: joined.username,
          gameType: joined.gameType
        };
        sessionStorage.setItem("paradox-table-player", JSON.stringify(room));
        setPath(`/games/${joined.gameType.toLowerCase()}/${room.pin}`);
        startPolling("table", room);
      } else {
        const joined = await post(`/api/games/${encodeURIComponent(pin)}/players`, { username });
        sessionStorage.removeItem("paradox-host");
        const room = { pin: joined.pin, playerId: joined.playerId, username: joined.username };
        sessionStorage.setItem("paradox-player", JSON.stringify(room));
        setPath(`/play/${room.pin}`);
        startPolling("player", room);
      }
    } catch (error) {
      button.disabled = false;
      notify(error.message);
    }
    return;
  }

  if (form.dataset.form === "answer-text") {
    const room = readSession("paradox-player");
    const answerText = new FormData(form).get("answerText")?.toString().trim();
    if (!room || !answerText) return notify("Type an answer before submitting.");
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await post(`/api/games/${encodeURIComponent(room.pin)}/answers`,
        { answerText },
        { "X-Player-Id": room.playerId });
      await refreshRoom();
    } catch (error) {
      button.disabled = false;
      notify(error.message);
    }
    return;
  }

  if (form.dataset.form === "create") {
    const button = event.submitter || form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await hostQuiz(form);
    } catch (error) {
      button.disabled = false;
      notify(error.message);
    }
  }
});

restoreSession();
