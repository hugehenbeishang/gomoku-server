/**
 * 五子棋游戏主服务器入口
 * 提供HTTP和WebSocket服务，处理游戏逻辑和房间管理
 */

const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');
const path = require('path');
const { roomManager } = require('./roomManager');
const gameLogic = require('./gameLogic');

// 创建Express应用
const app = express();

// 启用CORS
app.use(cors());

// 解析JSON请求体
app.use(express.json());

// 提供静态文件服务（从../web-test/目录）
app.use(express.static(path.join(__dirname, '..', 'web-test')));

// 创建HTTP服务器
const server = http.createServer(app);

// 创建WebSocket服务器，附加到HTTP服务器
const wss = new WebSocket.Server({ server });

// 存储WebSocket连接到玩家ID的映射
const wsPlayerMap = new Map();

/**
 * 发送WebSocket消息
 * @param {WebSocket} ws - WebSocket连接
 * @param {string} type - 消息类型
 * @param {object} data - 消息数据
 */
function send(ws, type, data) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type, data }));
  }
}

/**
 * 广播消息给房间中的所有玩家
 * @param {string} roomCode - 房间代码
 * @param {string} type - 消息类型
 * @param {object} data - 消息数据
 * @param {string} excludePlayerId - 排除的玩家ID（可选）
 */
function broadcast(roomCode, type, data, excludePlayerId = null) {
  const room = roomManager.rooms[roomCode];
  if (!room) return;
  
  room.players.forEach(player => {
    if (player.id !== excludePlayerId && player.ws) {
      send(player.ws, type, data);
    }
  });
}

/**
 * 处理创建房间请求
 * @param {WebSocket} ws - WebSocket连接
 * @param {object} data - 请求数据
 */
function handleCreateRoom(ws, data) {
  const { playerName } = data;
  
  if (!playerName || typeof playerName !== 'string' || playerName.trim() === '') {
    send(ws, 'error', { message: '玩家名称不能为空' });
    return;
  }
  
  // 创建房间
  const result = roomManager.createRoom(playerName.trim());
  
  if (result.success) {
    // 设置WebSocket连接
    wsPlayerMap.set(ws, result.data.playerId);
    roomManager.setPlayerWebSocket(result.data.playerId, ws);
    
    // 发送房间创建成功消息
    send(ws, 'room_created', {
      roomCode: result.data.roomCode,
      playerId: result.data.playerId,
      color: result.data.color
    });
  } else {
    send(ws, 'error', { message: result.data.message });
  }
}

/**
 * 处理加入房间请求
 * @param {WebSocket} ws - WebSocket连接
 * @param {object} data - 请求数据
 */
function handleJoinRoom(ws, data) {
  const { roomCode, playerName } = data;
  
  if (!roomCode || typeof roomCode !== 'string') {
    send(ws, 'error', { message: '房间代码无效' });
    return;
  }
  
  if (!playerName || typeof playerName !== 'string' || playerName.trim() === '') {
    send(ws, 'error', { message: '玩家名称不能为空' });
    return;
  }
  
  // 加入房间
  const result = roomManager.joinRoom(roomCode.trim(), playerName.trim());
  
  if (result.success) {
    // 设置WebSocket连接
    wsPlayerMap.set(ws, result.data.playerId);
    roomManager.setPlayerWebSocket(result.data.playerId, ws);
    
    if (result.data.gameStarted) {
      // 游戏开始，通知两个玩家
      const room = roomManager.rooms[roomCode];
      if (room) {
        // 通知黑棋玩家
        const blackPlayer = room.players.find(p => p.color === 'black');
        if (blackPlayer && blackPlayer.ws) {
          send(blackPlayer.ws, 'game_start', {
            blackPlayer: result.data.blackPlayer,
            whitePlayer: result.data.whitePlayer,
            currentTurn: 'black'
          });
        }
        
        // 通知白棋玩家
        send(ws, 'game_start', {
          blackPlayer: result.data.blackPlayer,
          whitePlayer: result.data.whitePlayer,
          currentTurn: 'black'
        });
        
        // 通知房间创建者有玩家加入
        broadcast(roomCode, 'player_joined', {
          playerName: playerName.trim(),
          color: result.data.color
        }, result.data.playerId);
      }
    } else {
      // 游戏未开始，通知房间创建者
      broadcast(roomCode, 'player_joined', {
        playerName: playerName.trim(),
        color: result.data.color
      }, result.data.playerId);
    }
  } else {
    send(ws, 'error', { message: result.data.message });
  }
}

/**
 * 处理落子请求
 * @param {WebSocket} ws - WebSocket连接
 * @param {object} data - 请求数据
 */
function handleMove(ws, data) {
  const { row, col } = data;
  const playerId = wsPlayerMap.get(ws);
  
  if (!playerId) {
    send(ws, 'error', { message: '你不在任何房间中' });
    return;
  }
  
  // 获取玩家所在房间
  const room = roomManager.getPlayerRoom(playerId);
  if (!room) {
    send(ws, 'error', { message: '房间不存在' });
    return;
  }
  
  // 检查游戏状态
  if (!room.game || room.game.state !== gameLogic.GAME_STATE.PLAYING) {
    send(ws, 'error', { message: '游戏未在进行中' });
    return;
  }
  
  // 执行落子
  const result = gameLogic.makeMove(room.game, playerId, row, col);
  
  if (result.success) {
    if (result.data.gameOver) {
      // 游戏结束
      room.state = roomManager.ROOM_STATE.FINISHED;
      
      // 广播落子消息
      broadcast(room.code, 'move_made', {
        row: result.data.row,
        col: result.data.col,
        color: result.data.color,
        gameOver: true,
        winner: result.data.winner,
        winningCells: result.data.winningCells
      });
      
      // 广播游戏结束消息
      broadcast(room.code, 'game_over', {
        winner: result.data.winner,
        winningCells: result.data.winningCells
      });
    } else {
      // 游戏继续
      broadcast(room.code, 'move_made', {
        row: result.data.row,
        col: result.data.col,
        color: result.data.color,
        currentTurn: result.data.currentTurn
      });
    }
  } else {
    send(ws, 'error', { message: result.data.message });
  }
}

/**
 * 处理离开房间请求
 * @param {WebSocket} ws - WebSocket连接
 */
function handleLeaveRoom(ws) {
  const playerId = wsPlayerMap.get(ws);
  
  if (!playerId) {
    send(ws, 'error', { message: '你不在任何房间中' });
    return;
  }
  
  // 获取房间代码
  const roomCode = roomManager.playerRooms[playerId];
  
  // 离开房间
  const result = roomManager.leaveRoom(playerId);
  
  if (result.success) {
    wsPlayerMap.delete(ws);
    
    // 通知房间中的其他玩家
    if (roomCode && !result.data.roomDeleted) {
      broadcast(roomCode, 'opponent_left', {
        playerName: '对手'
      });
    }
    
    send(ws, 'leave_room', { message: '已成功离开房间' });
  } else {
    send(ws, 'error', { message: result.data.message });
  }
}

/**
 * 处理列出房间请求
 * @param {WebSocket} ws - WebSocket连接
 */
function handleListRooms(ws) {
  const result = roomManager.listRooms();
  send(ws, 'room_list', result.data);
}

/**
 * 处理重启游戏请求
 * @param {WebSocket} ws - WebSocket连接
 */
function handleRestart(ws) {
  const playerId = wsPlayerMap.get(ws);
  
  if (!playerId) {
    send(ws, 'error', { message: '你不在任何房间中' });
    return;
  }
  
  // 处理重启请求
  const result = roomManager.handleRestartRequest(playerId);
  
  if (result.success) {
    if (result.data.restarted) {
      // 游戏重启成功，通知两个玩家
      const room = roomManager.getPlayerRoom(playerId);
      if (room) {
        broadcast(room.code, 'game_restart', {
          currentTurn: result.data.currentTurn
        });
      }
    } else {
      // 等待其他玩家同意
      send(ws, 'restart_status', {
        message: result.data.message,
        votedCount: result.data.votedCount,
        requiredVotes: result.data.requiredVotes
      });
      
      // 通知房间中的其他玩家
      const room = roomManager.getPlayerRoom(playerId);
      if (room) {
        broadcast(room.code, 'restart_request', {
          playerName: room.players.find(p => p.id === playerId)?.name || '对手',
          votedCount: result.data.votedCount,
          requiredVotes: result.data.requiredVotes
        }, playerId);
      }
    }
  } else {
    send(ws, 'error', { message: result.data.message });
  }
}

/**
 * 处理WebSocket连接
 */
wss.on('connection', (ws) => {
  console.log('[WebSocket] 新的连接建立');
  
  // 处理接收到的消息
  ws.on('message', (message) => {
    try {
      const parsed = JSON.parse(message.toString());
      const { type, data } = parsed;
      
      console.log(`[WebSocket] 收到消息: ${type}`, data);
      
      // 根据消息类型分发处理
      switch (type) {
        case 'create_room':
          handleCreateRoom(ws, data || {});
          break;
        case 'join_room':
          handleJoinRoom(ws, data || {});
          break;
        case 'move':
          handleMove(ws, data || {});
          break;
        case 'leave_room':
          handleLeaveRoom(ws);
          break;
        case 'list_rooms':
          handleListRooms(ws);
          break;
        case 'restart':
          handleRestart(ws);
          break;
        default:
          send(ws, 'error', { message: `未知的消息类型: ${type}` });
      }
    } catch (error) {
      console.error('[WebSocket] 消息解析错误:', error);
      send(ws, 'error', { message: '消息格式错误' });
    }
  });
  
  // 处理连接关闭
  ws.on('close', () => {
    console.log('[WebSocket] 连接关闭');
    
    const playerId = wsPlayerMap.get(ws);
    if (playerId) {
      // 获取房间代码
      const roomCode = roomManager.playerRooms[playerId];
      
      // 处理玩家断开连接
      const result = roomManager.handlePlayerDisconnect(playerId);
      
      if (result.success) {
        wsPlayerMap.delete(ws);
        
        // 通知房间中的其他玩家
        if (roomCode && !result.data.roomDeleted && result.data.remainingPlayer) {
          const remainingWs = roomManager.rooms[roomCode]?.players[0]?.ws;
          if (remainingWs) {
            send(remainingWs, 'opponent_left', {
              playerName: result.data.disconnectedPlayer?.name || '对手'
            });
          }
        }
      }
    }
  });
  
  // 处理错误
  ws.on('error', (error) => {
    console.error('[WebSocket] 连接错误:', error);
  });
});

// 启动HTTP服务器
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`[Server] 五子棋服务器已启动，端口: ${PORT}`);
  console.log(`[Server] HTTP地址: http://localhost:${PORT}`);
  console.log(`[Server] WebSocket地址: ws://localhost:${PORT}`);
  console.log(`[Server] 静态文件目录: ${path.join(__dirname, '..', 'web-test')}`);
});

// 优雅关闭服务器
process.on('SIGINT', () => {
  console.log('\n[Server] 正在关闭服务器...');
  
  // 停止清理定时器
  roomManager.stopCleanupTimer();
  
  // 关闭WebSocket服务器
  wss.close(() => {
    console.log('[Server] WebSocket服务器已关闭');
  });
  
  // 关闭HTTP服务器
  server.close(() => {
    console.log('[Server] HTTP服务器已关闭');
    process.exit(0);
  });
});

// 处理未捕获的异常
process.on('uncaughtException', (error) => {
  console.error('[Server] 未捕获的异常:', error);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[Server] 未处理的Promise拒绝:', reason);
});