/**
 * 五子棋游戏逻辑模块
 * 包含棋盘状态管理、走步验证、胜负判断等功能
 */

// 游戏状态常量
const GAME_STATE = {
  WAITING: 'waiting',      // 等待玩家加入
  PLAYING: 'playing',      // 游戏进行中
  FINISHED: 'finished'     // 游戏结束
};

// 棋子颜色
const COLORS = {
  BLACK: 'black',
  WHITE: 'white'
};

// 棋盘大小
const BOARD_SIZE = 15;

/**
 * 创建新的游戏实例
 * @param {string} blackPlayerId - 黑棋玩家ID
 * @param {string} whitePlayerId - 白棋玩家ID
 * @returns {object} 游戏实例对象
 */
function createGame(blackPlayerId, whitePlayerId) {
  // 初始化15x15棋盘，0表示空位
  const board = Array(BOARD_SIZE).fill().map(() => Array(BOARD_SIZE).fill(0));
  
  return {
    board: board,
    state: GAME_STATE.WAITING,
    currentTurn: COLORS.BLACK,  // 黑棋先手
    blackPlayerId: blackPlayerId,
    whitePlayerId: whitePlayerId,
    moveHistory: [],  // 走步历史记录
    winner: null,
    winningCells: []  // 获胜的棋子位置
  };
}

/**
 * 验证走步是否合法
 * @param {object} game - 游戏实例
 * @param {number} row - 行号 (0-14)
 * @param {number} col - 列号 (0-14)
 * @returns {object} 验证结果 {valid: boolean, message: string}
 */
function validateMove(game, row, col) {
  // 检查游戏状态
  if (game.state !== GAME_STATE.PLAYING) {
    return { valid: false, message: '游戏未在进行中' };
  }
  
  // 检查边界
  if (row < 0 || row >= BOARD_SIZE || col < 0 || col >= BOARD_SIZE) {
    return { valid: false, message: '落子位置超出棋盘边界' };
  }
  
  // 检查位置是否为空
  if (game.board[row][col] !== 0) {
    return { valid: false, message: '该位置已有棋子' };
  }
  
  return { valid: true, message: '落子合法' };
}

/**
 * 执行走步
 * @param {object} game - 游戏实例
 * @param {string} playerId - 玩家ID
 * @param {number} row - 行号
 * @param {number} col - 列号
 * @returns {object} 执行结果 {success: boolean, data: object}
 */
function makeMove(game, playerId, row, col) {
  // 检查是否轮到该玩家
  const playerColor = getPlayerColor(game, playerId);
  if (!playerColor) {
    return { success: false, data: { message: '你不是该游戏的玩家' } };
  }
  
  if (game.currentTurn !== playerColor) {
    return { success: false, data: { message: '现在不是你的回合' } };
  }
  
  // 验证走步
  const validation = validateMove(game, row, col);
  if (!validation.valid) {
    return { success: false, data: { message: validation.message } };
  }
  
  // 执行落子
  const colorValue = playerColor === COLORS.BLACK ? 1 : 2;
  game.board[row][col] = colorValue;
  
  // 记录走步历史
  game.moveHistory.push({
    row: row,
    col: col,
    color: playerColor,
    timestamp: Date.now()
  });
  
  // 检查是否获胜
  const winResult = checkWin(game, row, col, colorValue);
  if (winResult.won) {
    game.state = GAME_STATE.FINISHED;
    game.winner = playerColor;
    game.winningCells = winResult.winningCells;
    
    return {
      success: true,
      data: {
        row: row,
        col: col,
        color: playerColor,
        gameOver: true,
        winner: playerColor,
        winningCells: winResult.winningCells
      }
    };
  }
  
  // 检查平局（棋盘满了）
  if (game.moveHistory.length === BOARD_SIZE * BOARD_SIZE) {
    game.state = GAME_STATE.FINISHED;
    game.winner = 'draw';
    
    return {
      success: true,
      data: {
        row: row,
        col: col,
        color: playerColor,
        gameOver: true,
        winner: 'draw',
        winningCells: []
      }
    };
  }
  
  // 切换回合
  game.currentTurn = game.currentTurn === COLORS.BLACK ? COLORS.WHITE : COLORS.BLACK;
  
  return {
    success: true,
    data: {
      row: row,
      col: col,
      color: playerColor,
      gameOver: false,
      currentTurn: game.currentTurn
    }
  };
}

/**
 * 获取玩家颜色
 * @param {object} game - 游戏实例
 * @param {string} playerId - 玩家ID
 * @returns {string|null} 玩家颜色或null
 */
function getPlayerColor(game, playerId) {
  if (playerId === game.blackPlayerId) {
    return COLORS.BLACK;
  } else if (playerId === game.whitePlayerId) {
    return COLORS.WHITE;
  }
  return null;
}

/**
 * 检查是否获胜
 * @param {object} game - 游戏实例
 * @param {number} row - 最后落子的行号
 * @param {number} col - 最后落子的列号
 * @param {number} colorValue - 棋子值 (1=黑, 2=白)
 * @returns {object} 获胜结果 {won: boolean, winningCells: array}
 */
function checkWin(game, row, col, colorValue) {
  // 四个方向：水平、垂直、主对角线、副对角线
  const directions = [
    { dr: 0, dc: 1 },   // 水平
    { dr: 1, dc: 0 },   // 垂直
    { dr: 1, dc: 1 },   // 主对角线（右下）
    { dr: 1, dc: -1 }   // 副对角线（左下）
  ];
  
  for (const dir of directions) {
    const cells = [{ row, col }]; // 从当前棋子开始
    
    // 正向检查
    for (let i = 1; i < 5; i++) {
      const r = row + dir.dr * i;
      const c = col + dir.dc * i;
      
      if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE) {
        break;
      }
      
      if (game.board[r][c] !== colorValue) {
        break;
      }
      
      cells.push({ row: r, col: c });
    }
    
    // 反向检查
    for (let i = 1; i < 5; i++) {
      const r = row - dir.dr * i;
      const c = col - dir.dc * i;
      
      if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE) {
        break;
      }
      
      if (game.board[r][c] !== colorValue) {
        break;
      }
      
      cells.push({ row: r, col: c });
    }
    
    // 检查是否连成5个
    if (cells.length >= 5) {
      return { won: true, winningCells: cells };
    }
  }
  
  return { won: false, winningCells: [] };
}

/**
 * 重启游戏
 * @param {object} game - 游戏实例
 * @returns {object} 重启结果
 */
function restartGame(game) {
  // 重置棋盘
  game.board = Array(BOARD_SIZE).fill().map(() => Array(BOARD_SIZE).fill(0));
  
  // 重置游戏状态
  game.state = GAME_STATE.PLAYING;
  game.currentTurn = COLORS.BLACK;  // 黑棋先手
  game.moveHistory = [];
  game.winner = null;
  game.winningCells = [];
  
  // 交换玩家颜色
  const temp = game.blackPlayerId;
  game.blackPlayerId = game.whitePlayerId;
  game.whitePlayerId = temp;
  
  return {
    success: true,
    data: {
      currentTurn: game.currentTurn,
      blackPlayerId: game.blackPlayerId,
      whitePlayerId: game.whitePlayerId
    }
  };
}

/**
 * 获取游戏状态
 * @param {object} game - 游戏实例
 * @returns {object} 游戏状态信息
 */
function getGameState(game) {
  return {
    board: game.board,
    state: game.state,
    currentTurn: game.currentTurn,
    blackPlayerId: game.blackPlayerId,
    whitePlayerId: game.whitePlayerId,
    moveHistory: game.moveHistory,
    winner: game.winner,
    winningCells: game.winningCells
  };
}

// 导出模块
module.exports = {
  GAME_STATE,
  COLORS,
  BOARD_SIZE,
  createGame,
  validateMove,
  makeMove,
  getPlayerColor,
  checkWin,
  restartGame,
  getGameState
};