/**
 * 房间管理模块
 * 管理游戏房间的创建、加入、离开等功能
 */

const { v4: uuidv4 } = require('uuid');
const gameLogic = require('./gameLogic');

// 房间状态常量
const ROOM_STATE = {
  WAITING: 'waiting',      // 等待玩家加入
  PLAYING: 'playing',      // 游戏进行中
  FINISHED: 'finished'     // 游戏结束
};

class RoomManager {
  constructor() {
    // 存储所有房间 {roomCode: roomObject}
    this.rooms = {};
    
    // 存储玩家到房间的映射 {playerId: roomCode}
    this.playerRooms = {};
    
    // 启动自动清理定时器（每30秒检查一次空房间）
    this.cleanupInterval = setInterval(() => this.cleanupEmptyRooms(), 30000);
  }
  
  /**
   * 生成6位数房间代码
   * @returns {string} 6位数房间代码
   */
  generateRoomCode() {
    let code;
    do {
      // 生成6位随机数作为房间代码
      code = Math.floor(100000 + Math.random() * 900000).toString();
    } while (this.rooms[code]); // 确保代码唯一
    return code;
  }
  
  /**
   * 创建新房间
   * @param {string} playerName - 玩家名称
   * @returns {object} 创建结果 {success: boolean, data: object}
   */
  createRoom(playerName) {
    // 生成房间代码
    const roomCode = this.generateRoomCode();
    const playerId = uuidv4();
    
    // 创建房间对象
    const room = {
      code: roomCode,
      state: ROOM_STATE.WAITING,
      players: [
        {
          id: playerId,
          name: playerName,
          color: 'black',  // 创建者执黑
          ws: null  // WebSocket连接，稍后设置
        }
      ],
      game: null,  // 游戏实例，玩家加入后创建
      createdAt: Date.now(),
      restartVotes: {}  // 重启投票记录
    };
    
    // 保存房间
    this.rooms[roomCode] = room;
    
    // 记录玩家所在房间
    this.playerRooms[playerId] = roomCode;
    
    return {
      success: true,
      data: {
        roomCode: roomCode,
        playerId: playerId,
        color: 'black'
      }
    };
  }
  
  /**
   * 加入房间
   * @param {string} roomCode - 房间代码
   * @param {string} playerName - 玩家名称
   * @returns {object} 加入结果 {success: boolean, data: object}
   */
  joinRoom(roomCode, playerName) {
    // 检查房间是否存在
    const room = this.rooms[roomCode];
    if (!room) {
      return { success: false, data: { message: '房间不存在' } };
    }
    
    // 检查房间状态
    if (room.state !== ROOM_STATE.WAITING) {
      return { success: false, data: { message: '房间已满或游戏已开始' } };
    }
    
    // 检查房间人数
    if (room.players.length >= 2) {
      return { success: false, data: { message: '房间已满' } };
    }
    
    // 创建新玩家
    const playerId = uuidv4();
    const player = {
      id: playerId,
      name: playerName,
      color: 'white',  // 加入者执白
      ws: null
    };
    
    // 添加玩家到房间
    room.players.push(player);
    
    // 记录玩家所在房间
    this.playerRooms[playerId] = roomCode;
    
    // 如果房间满2人，开始游戏
    if (room.players.length === 2) {
      room.state = ROOM_STATE.PLAYING;
      
      // 创建游戏实例，黑棋玩家先
      const blackPlayer = room.players.find(p => p.color === 'black');
      const whitePlayer = room.players.find(p => p.color === 'white');
      room.game = gameLogic.createGame(blackPlayer.id, whitePlayer.id);
      room.game.state = gameLogic.GAME_STATE.PLAYING;
      
      return {
        success: true,
        data: {
          playerId: playerId,
          color: 'white',
          gameStarted: true,
          blackPlayer: blackPlayer.name,
          whitePlayer: whitePlayer.name
        }
      };
    }
    
    return {
      success: true,
      data: {
        playerId: playerId,
        color: 'white',
        gameStarted: false
      }
    };
  }
  
  /**
   * 离开房间
   * @param {string} playerId - 玩家ID
   * @returns {object} 离开结果 {success: boolean, data: object}
   */
  leaveRoom(playerId) {
    // 查找玩家所在房间
    const roomCode = this.playerRooms[playerId];
    if (!roomCode) {
      return { success: false, data: { message: '你不在任何房间中' } };
    }
    
    const room = this.rooms[roomCode];
    if (!room) {
      // 房间不存在，清理玩家记录
      delete this.playerRooms[playerId];
      return { success: false, data: { message: '房间不存在' } };
    }
    
    // 从房间中移除玩家
    room.players = room.players.filter(p => p.id !== playerId);
    delete this.playerRooms[playerId];
    
    // 通知房间中的其他玩家
    const remainingPlayers = room.players.map(p => ({
      id: p.id,
      name: p.name
    }));
    
    // 如果房间为空，删除房间
    if (room.players.length === 0) {
      delete this.rooms[roomCode];
      return {
        success: true,
        data: {
          message: '已离开房间',
          roomDeleted: true,
          remainingPlayers: []
        }
      };
    }
    
    // 如果房间还有玩家，通知他们对手离开
    return {
      success: true,
      data: {
        message: '已离开房间',
        roomDeleted: false,
        remainingPlayers: remainingPlayers
      }
    };
  }
  
  /**
   * 列出所有可加入的房间
   * @returns {object} 房间列表
   */
  listRooms() {
    const availableRooms = [];
    
    for (const roomCode in this.rooms) {
      const room = this.rooms[roomCode];
      
      // 只列出等待中的房间（未满）
      if (room.state === ROOM_STATE.WAITING && room.players.length < 2) {
        availableRooms.push({
          code: roomCode,
          hostName: room.players[0]?.name || '未知玩家',
          playerCount: room.players.length,
          createdAt: room.createdAt
        });
      }
    }
    
    return {
      success: true,
      data: {
        rooms: availableRooms
      }
    };
  }
  
  /**
   * 获取房间信息
   * @param {string} roomCode - 房间代码
   * @returns {object} 房间信息
   */
  getRoomInfo(roomCode) {
    const room = this.rooms[roomCode];
    if (!room) {
      return { success: false, data: { message: '房间不存在' } };
    }
    
    return {
      success: true,
      data: {
        code: room.code,
        state: room.state,
        players: room.players.map(p => ({
          id: p.id,
          name: p.name,
          color: p.color
        })),
        game: room.game ? gameLogic.getGameState(room.game) : null,
        createdAt: room.createdAt
      }
    };
  }
  
  /**
   * 处理玩家断开连接
   * @param {string} playerId - 玩家ID
   * @returns {object} 处理结果
   */
  handlePlayerDisconnect(playerId) {
    // 查找玩家所在房间
    const roomCode = this.playerRooms[playerId];
    if (!roomCode) {
      return { success: false, data: { message: '玩家不在任何房间中' } };
    }
    
    const room = this.rooms[roomCode];
    if (!room) {
      delete this.playerRooms[playerId];
      return { success: false, data: { message: '房间不存在' } };
    }
    
    // 找到断开的玩家
    const disconnectedPlayer = room.players.find(p => p.id === playerId);
    if (!disconnectedPlayer) {
      delete this.playerRooms[playerId];
      return { success: false, data: { message: '玩家不在该房间中' } };
    }
    
    // 从房间中移除玩家
    room.players = room.players.filter(p => p.id !== playerId);
    delete this.playerRooms[playerId];
    
    // 获取剩余玩家
    const remainingPlayer = room.players[0];
    
    // 如果房间为空，删除房间
    if (room.players.length === 0) {
      delete this.rooms[roomCode];
      return {
        success: true,
        data: {
          message: '玩家断开连接，房间已删除',
          roomDeleted: true,
          remainingPlayer: null
        }
      };
    }
    
    // 如果房间还有玩家，返回需要通知的玩家信息
    return {
      success: true,
      data: {
        message: '玩家断开连接',
        roomDeleted: false,
        remainingPlayer: remainingPlayer ? {
          id: remainingPlayer.id,
          name: remainingPlayer.name
        } : null,
        disconnectedPlayer: {
          id: disconnectedPlayer.id,
          name: disconnectedPlayer.name
        }
      }
    };
  }
  
  /**
   * 处理重启请求
   * @param {string} playerId - 玩家ID
   * @returns {object} 重启结果
   */
  handleRestartRequest(playerId) {
    // 查找玩家所在房间
    const roomCode = this.playerRooms[playerId];
    if (!roomCode) {
      return { success: false, data: { message: '你不在任何房间中' } };
    }
    
    const room = this.rooms[roomCode];
    if (!room) {
      return { success: false, data: { message: '房间不存在' } };
    }
    
    // 检查游戏是否已结束
    if (!room.game || room.game.state !== gameLogic.GAME_STATE.FINISHED) {
      return { success: false, data: { message: '游戏尚未结束，无法重启' } };
    }
    
    // 记录重启投票
    if (!room.restartVotes) {
      room.restartVotes = {};
    }
    room.restartVotes[playerId] = true;
    
    // 检查是否所有玩家都同意重启
    const allVoted = room.players.every(p => room.restartVotes[p.id]);
    
    if (allVoted && room.players.length === 2) {
      // 所有玩家同意，重启游戏
      const restartResult = gameLogic.restartGame(room.game);
      
      // 重置房间状态
      room.state = ROOM_STATE.PLAYING;
      room.restartVotes = {};
      
      return {
        success: true,
        data: {
          message: '所有玩家同意重启，游戏已重启',
          restarted: true,
          currentTurn: restartResult.data.currentTurn,
          blackPlayerId: restartResult.data.blackPlayerId,
          whitePlayerId: restartResult.data.whitePlayerId
        }
      };
    }
    
    // 还有玩家未投票
    const votedCount = Object.keys(room.restartVotes).length;
    const requiredVotes = room.players.length;
    
    return {
      success: true,
      data: {
        message: `重启请求已记录，等待其他玩家同意 (${votedCount}/${requiredVotes})`,
        restarted: false,
        votedCount: votedCount,
        requiredVotes: requiredVotes
      }
    };
  }
  
  /**
   * 获取玩家所在的房间
   * @param {string} playerId - 玩家ID
   * @returns {object|null} 房间对象或null
   */
  getPlayerRoom(playerId) {
    const roomCode = this.playerRooms[playerId];
    if (!roomCode) {
      return null;
    }
    return this.rooms[roomCode] || null;
  }
  
  /**
   * 获取房间中的玩家WebSocket连接
   * @param {string} roomCode - 房间代码
   * @returns {array} 玩家WebSocket连接数组
   */
  getRoomWebSockets(roomCode) {
    const room = this.rooms[roomCode];
    if (!room) {
      return [];
    }
    
    return room.players
      .filter(p => p.ws !== null)
      .map(p => p.ws);
  }
  
  /**
   * 设置玩家的WebSocket连接
   * @param {string} playerId - 玩家ID
   * @param {object} ws - WebSocket连接
   */
  setPlayerWebSocket(playerId, ws) {
    const roomCode = this.playerRooms[playerId];
    if (!roomCode) {
      return false;
    }
    
    const room = this.rooms[roomCode];
    if (!room) {
      return false;
    }
    
    const player = room.players.find(p => p.id === playerId);
    if (player) {
      player.ws = ws;
      return true;
    }
    
    return false;
  }
  
  /**
   * 清理空房间（自动调用）
   */
  cleanupEmptyRooms() {
    const now = Date.now();
    const maxAge = 30 * 60 * 1000; // 30分钟
    
    for (const roomCode in this.rooms) {
      const room = this.rooms[roomCode];
      
      // 删除空房间或超时房间
      if (room.players.length === 0 || (now - room.createdAt > maxAge)) {
        // 清理玩家记录
        room.players.forEach(p => {
          if (this.playerRooms[p.id] === roomCode) {
            delete this.playerRooms[p.id];
          }
        });
        
        delete this.rooms[roomCode];
        console.log(`[RoomManager] 清理房间: ${roomCode}`);
      }
    }
  }
  
  /**
   * 停止清理定时器（用于测试或关闭服务器）
   */
  stopCleanupTimer() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
  }
  
  /**
   * 获取所有房间信息（用于调试）
   * @returns {object} 所有房间信息
   */
  getAllRoomsInfo() {
    const roomsInfo = {};
    
    for (const roomCode in this.rooms) {
      const room = this.rooms[roomCode];
      roomsInfo[roomCode] = {
        code: room.code,
        state: room.state,
        playerCount: room.players.length,
        players: room.players.map(p => ({
          id: p.id,
          name: p.name,
          color: p.color
        })),
        createdAt: room.createdAt
      };
    }
    
    return roomsInfo;
  }
}

// 创建单例实例
const roomManager = new RoomManager();

// 导出模块
module.exports = {
  ROOM_STATE,
  roomManager
};