const board = document.getElementById('game-board');
const resetButton = document.getElementById('reset-button');
const timerDisplay = document.getElementById('timer');
const movesDisplay = document.getElementById('moves');
const shareResult = document.getElementById('share-result');
const confetti = document.getElementById('confetti');
const bestTimeDisplay = document.getElementById('best-time');
const bestTimeDateDisplay = document.getElementById('best-time-date');
const messageDisplay = document.getElementById('message');
const missMessages = [
    'おしい！ もう一度！',
    'あれれ？ 相棒はどこ？',
    'この2枚、覚えておこう！',
    'ひと休みして、深呼吸！',
    'みっちーも考え中…',
    '今の絵、どこかで見た？',
    '次はそろうかも！',
    'かくれんぼが上手だね！',
    'あわてず、じっくり！',
    'こみっちーも応援してるよ！',
];
let lastMissMessage = '';

const levelMenu = document.getElementById('level-menu');
const game = document.getElementById('game');
const currentLevel = document.getElementById('current-level');
const changeLevel = document.getElementById('change-level');
const levelButtons = levelMenu.querySelectorAll('button');
const originals = [
    '手を振るみっちー', '青いこみっちー', 'ピンクのこみっちー', 'みんな一緒',
    'お祈り', '大喜び', '読書', 'マイク',
].map((label, index) => ({ label, src: `jpg/mit_00${index + 1}.jpg` }));

// The sheet has four columns and three rows, in reading order.
const activities = [
    'ギター', 'ひまわり', 'バスケットボール', 'コックさん',
    'スイカ', '傘', 'ヘッドホン', 'プレゼント',
    '金魚', '浮き輪', '三日月', 'ハート',
].map((label, cell) => ({ label, cell, src: './image/mit-activities.png' }));

const levels = {
    '4x4': { columns: 4, panels: originals },
    '4x5': { columns: 4, panels: activities.slice(0, 10) },
    '5x6': { columns: 5, panels: [...activities, ...originals.slice(0, 3)] },
};
let selectedButton;
let level;
const legacyBestScoreStorageKey = 'memory-puzzle-best-score';

let firstTile = null;
let matchedPairs = 0;
let hideTimerId = null;
let moves = 0;
let isGameCleared = false;
let timerId = null;
let startTime = null;
let elapsedTime = 0;
const sessionScores = new Map();
let bestScore = null;
const unsavedLevels = new Set();

levelButtons.forEach(button => {
    button.addEventListener('click', () => {
        selectedButton = button;
        level = levels[button.dataset.level];
        currentLevel.textContent = button.textContent.trim();
        levelMenu.hidden = true;
        game.hidden = false;
        resetGame();
        currentLevel.focus();
    });
});
changeLevel.addEventListener('click', () => {
    if (timerId !== null && !window.confirm('今のゲームを終了して難易度を変えますか？')) return;
    clearBoard();
    game.hidden = true;
    levelMenu.hidden = false;
    selectedButton.focus();
});
resetButton.addEventListener('click', resetGame);

function clearBoard() {
    stopTimer();
    window.clearTimeout(hideTimerId);
    hideTimerId = null;
    firstTile = null;
    board.replaceChildren();
    confetti.replaceChildren();
}

function resetGame() {
    clearBoard();
    shareResult.hidden = true;
    shareResult.removeAttribute('href');
    resetButton.textContent = 'リセット';

    matchedPairs = 0;
    moves = 0;
    isGameCleared = false;
    startTime = null;
    elapsedTime = 0;

    timerDisplay.textContent = formatSeconds(elapsedTime);
    movesDisplay.textContent = moves;
    loadBestScore();
    renderBestScore();

    board.style.setProperty('--columns', level.columns);
    board.classList.toggle('compact', level.columns > 4);

    messageDisplay.textContent = '絵柄を読み込み中…';
    board.setAttribute('aria-busy', 'true');

    const deck = shuffle([...level.panels, ...level.panels]);
    deck.forEach((panel, index) => {
        const tile = document.createElement('button');
        tile.className = 'tile';
        tile.type = 'button';
        tile.disabled = true;
        tile.dataset.symbol = panel.label;
        tile.dataset.position = `${index + 1}番`;
        hideTile(tile);
        tile.addEventListener('click', () => flipTile(tile));

        const tileImage = document.createElement('img');
        tileImage.className = 'tile-image';
        tileImage.src = panel.src;
        tileImage.alt = '';
        tileImage.draggable = false;
        if (panel.cell !== undefined) {
            tileImage.classList.add('activity');
            tileImage.style.left = `${-100 * (panel.cell % 4)}%`;
            tileImage.style.top = `${-100 * Math.floor(panel.cell / 4)}%`;
        }
        tile.appendChild(tileImage);

        const tileCover = document.createElement('span');
        tileCover.className = 'tile-cover';
        tileCover.textContent = '?';
        tile.appendChild(tileCover);

        board.appendChild(tile);
    });
    prepareBoard();
}

async function prepareBoard() {
    const images = [...board.querySelectorAll('img')];
    const results = await Promise.allSettled(images.map(image => image.decode()));
    // A reset or a level change may have replaced the board while images loaded.
    if (!board.contains(images[0])) return;

    board.setAttribute('aria-busy', 'false');
    if (results.some(result => result.status === 'rejected')) {
        messageDisplay.textContent = '画像を読み込めません。リセットで再試行';
        return;
    }
    for (const button of board.children) button.disabled = false;
    messageDisplay.textContent = '1枚めくるとスタート！';
}

function flipTile(tile) {
    if (
        isGameCleared ||
        hideTimerId !== null ||
        tile.classList.contains('flipped') ||
        tile.classList.contains('matched')
    ) {
        return;
    }

    startTimerIfNeeded();
    revealTile(tile);

    if (!firstTile) {
        firstTile = tile;
        messageDisplay.textContent = '同じ絵を探そう！';
        return;
    }

    moves += 1;
    movesDisplay.textContent = moves;
    if (tile.dataset.symbol === firstTile.dataset.symbol) {
        tile.classList.add('matched');
        firstTile.classList.add('matched');
        matchedPairs += 1;
        firstTile = null;

        if (matchedPairs === level.panels.length) {
            finishGame();
        } else {
            messageDisplay.textContent = 'ナイス！ この調子です。';
        }

        return;
    }

    const previousTile = firstTile;
    firstTile = null;
    const choices = missMessages.filter(message => message !== lastMissMessage);
    lastMissMessage = choices[Math.floor(Math.random() * choices.length)];
    messageDisplay.textContent = lastMissMessage;

    hideTimerId = window.setTimeout(() => {
        hideTile(previousTile);
        hideTile(tile);
        hideTimerId = null;
    }, 800);
}

function finishGame() {
    isGameCleared = true;
    elapsedTime = Date.now() - startTime;
    timerDisplay.textContent = formatSeconds(elapsedTime);
    stopTimer();

    const result = saveBestScore(elapsedTime);
    renderBestScore();

    const score = `${formatBestTime(elapsedTime)}・${moves}手`;
    messageDisplay.textContent = result.isNewBest ? 'クリア！ 自己ベスト更新！' : '全ペアクリア！';
    const spokenScore = document.createElement('span');
    spokenScore.className = 'visually-hidden';
    spokenScore.textContent = score;
    messageDisplay.appendChild(spokenScore);
    resetButton.textContent = 'もう一度遊ぶ';

    const intent = new URL('https://twitter.com/intent/tweet');
    const gameUrl = document.querySelector('meta[property="og:url"]').content;
    intent.searchParams.set('text', [
        `${currentLevel.textContent}を${score}でクリア！ #${document.title}`,
        gameUrl,
        '@kanachi0707',
    ].join('\n'));
    shareResult.href = intent.href;
    shareResult.hidden = false;
    celebrate();
}

function celebrate() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !confetti.animate) {
        return;
    }

    const colors = ['#7c3aed', '#ffca38', '#e94c99', '#30bba5', '#438afa'];
    const distance = confetti.clientHeight;
    for (let i = 0; i < 48; i += 1) {
        const piece = document.createElement('span');
        piece.style.backgroundColor = colors[i % colors.length];
        piece.style.left = `${Math.random() * 100}%`;
        confetti.appendChild(piece);
        const fall = piece.animate([
            { transform: 'translateY(-16px)', opacity: 1 },
            { transform: `translate(${Math.random() * 100 - 50}px, ${distance}px) rotate(540deg)`, opacity: 0 },
        ], { duration: 1200 + Math.random() * 600, delay: Math.random() * 400 });
        fall.onfinish = () => piece.remove();
    }
}

function revealTile(tile) {
    tile.classList.add('flipped');
    tile.setAttribute('aria-label', `${tile.dataset.position}、${tile.dataset.symbol}`);
}

function hideTile(tile) {
    tile.classList.remove('flipped');
    tile.setAttribute('aria-label', `${tile.dataset.position}、伏せられたタイル`);
}

function startTimerIfNeeded() {
    if (timerId) {
        return;
    }

    startTime = Date.now() - elapsedTime;
    timerId = window.setInterval(() => {
        elapsedTime = Date.now() - startTime;
        timerDisplay.textContent = formatSeconds(elapsedTime);
    }, 100);
}

function stopTimer() {
    if (!timerId) {
        return;
    }

    window.clearInterval(timerId);
    timerId = null;
}

function scoreKeys() {
    // Keep the original keys for existing 4x4 players.
    const id = selectedButton.dataset.level;
    const suffix = id === '4x4' ? '' : `-${id}`;
    return {
        bestTimeStorageKey: `memory-puzzle-best-time-ms${suffix}`,
        bestTimeDateStorageKey: `memory-puzzle-best-time-achieved-at${suffix}`,
    };
}

function loadBestScore() {
    bestScore = sessionScores.get(level) ?? null;
    if (unsavedLevels.has(level)) {
        return;
    }

    const { bestTimeStorageKey, bestTimeDateStorageKey } = scoreKeys();
    try {
        const storage = window.localStorage;
        const timeMs = parseStoredTime(storage.getItem(bestTimeStorageKey));
        if (timeMs !== null) {
            const achievedAt = storage.getItem(bestTimeDateStorageKey)?.trim() || null;
            bestScore = { timeMs, achievedAt };
            sessionScores.set(level, bestScore);
            return;
        }

        const legacy = level === levels['4x4'] && storage.getItem(legacyBestScoreStorageKey);
        bestScore = legacy ? parseLegacyBestScore(legacy) : null;
        if (bestScore) {
            persistBestScore();
        } else {
            sessionScores.delete(level);
        }
    } catch {
        // Keep the last known score for this page if storage access is blocked.
        unsavedLevels.add(level);
    }
}

function parseLegacyBestScore(rawValue) {
    const numericValue = parseStoredTime(rawValue);
    if (numericValue !== null) {
        return {
            timeMs: numericValue,
            achievedAt: null,
        };
    }

    try {
        const parsed = JSON.parse(rawValue);
        const timeMs = parseStoredTime(parsed?.timeMs);
        if (timeMs === null) {
            return null;
        }

        return {
            timeMs,
            achievedAt: typeof parsed.achievedAt === 'string' ? parsed.achievedAt : null,
        };
    } catch {
        return null;
    }
}

function saveBestScore(timeMs) {
    loadBestScore();
    const shouldUpdate =
        !bestScore ||
        timeMs < bestScore.timeMs ||
        (timeMs === bestScore.timeMs && !bestScore.achievedAt);

    if (timeMs > 0 && shouldUpdate) {
        bestScore = { timeMs, achievedAt: new Date().toISOString() };
        persistBestScore();
        return { isNewBest: true };
    }

    return { isNewBest: false };
}

function persistBestScore() {
    sessionScores.set(level, bestScore);
    if (unsavedLevels.has(level)) {
        return;
    }

    const { bestTimeStorageKey, bestTimeDateStorageKey } = scoreKeys();
    try {
        const storage = window.localStorage;
        const previousTime = storage.getItem(bestTimeStorageKey);
        storage.setItem(bestTimeStorageKey, String(bestScore.timeMs));
        try {
            if (bestScore.achievedAt) {
                storage.setItem(bestTimeDateStorageKey, bestScore.achievedAt);
            } else {
                storage.removeItem(bestTimeDateStorageKey);
            }
        } catch {
            // Avoid pairing a new time with an old date if the second write fails.
            unsavedLevels.add(level);
            if (previousTime === null) {
                storage.removeItem(bestTimeStorageKey);
            } else {
                storage.setItem(bestTimeStorageKey, previousTime);
            }
        }
    } catch {
        unsavedLevels.add(level);
    }
}

function renderBestScore() {
    if (!bestScore) {
        bestTimeDisplay.textContent = '--';
        bestTimeDateDisplay.textContent = '--';
        return;
    }

    bestTimeDisplay.textContent = formatBestTime(bestScore.timeMs);
    bestTimeDateDisplay.textContent = bestScore.achievedAt
        ? formatDateTime(bestScore.achievedAt)
        : '日時不明';
}

function parseStoredTime(rawValue) {
    if (typeof rawValue !== 'number' && typeof rawValue !== 'string') {
        return null;
    }

    const timeMs = Number(rawValue);
    return Number.isFinite(timeMs) && timeMs > 0 ? timeMs : null;
}

function formatSeconds(timeMs) {
    return (timeMs / 1000).toFixed(1).padStart(4, '0');
}

function formatBestTime(timeMs) {
    return `${formatSeconds(timeMs)}秒`;
}

function formatDateTime(isoString) {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) {
        return '日時不明';
    }

    return new Intl.DateTimeFormat('ja-JP', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    }).format(date);
}

function shuffle(items) {
    for (let i = items.length - 1; i > 0; i -= 1) {
        const randomIndex = Math.floor(Math.random() * (i + 1));
        [items[i], items[randomIndex]] = [items[randomIndex], items[i]];
    }

    return items;
}
