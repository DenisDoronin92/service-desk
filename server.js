const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const ExcelJS = require('exceljs');
const bcrypt = require('bcryptjs');
const cors = require('cors');
const fs = require('fs');

const app = express();
const PORT = 3000;
const JWT_SECRET = 'your-super-secret-key-change-in-production';

// Middleware
app.use(cors());
app.use(express.json());
app.use('/uploads', express.static('uploads'));
app.use(express.static('frontend'));

// Настройка базы данных
const db = new sqlite3.Database('./database/tickets.db');

// Создание таблиц с правильной структурой
db.serialize(() => {
  // Таблица пользователей
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role TEXT DEFAULT 'dispatcher',
    permissions TEXT DEFAULT '{}',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);
  
  // Таблица заявок
  db.run(`CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT,
    status TEXT DEFAULT 'open',
    priority TEXT DEFAULT 'medium',
    category TEXT,
    company TEXT DEFAULT 'Сервионика',
    ordered_part TEXT,
    creator_id INTEGER NOT NULL,
    assigned_to INTEGER,
    deadline DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (creator_id) REFERENCES users (id),
    FOREIGN KEY (assigned_to) REFERENCES users (id)
  )`);
  
  // Таблица вложений
  db.run(`CREATE TABLE IF NOT EXISTS attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id INTEGER NOT NULL,
    filename TEXT NOT NULL,
    original_name TEXT NOT NULL,
    path TEXT NOT NULL,
    type TEXT DEFAULT 'photo',
    uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (ticket_id) REFERENCES tickets (id)
  )`);
  
  // Таблица комментариев
  db.run(`CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    comment TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (ticket_id) REFERENCES tickets (id),
    FOREIGN KEY (user_id) REFERENCES users (id)
  )`);
  
  // Создание главного администратора (Денис)
  const adminPassword = bcrypt.hashSync('admin123', 10);
  db.run(`INSERT OR IGNORE INTO users (name, email, password, role, permissions) 
          VALUES (?, ?, ?, ?, ?)`, 
          ['Денис', 'denis@example.com', adminPassword, 'admin', JSON.stringify({
            all: true,
            user_manage: true,
            ticket_manage: true,
            export: true,
            view_acts: true,
            delete_tickets: true,
            reopen_ticket: true,
            set_awaiting: true
          })], function(err) {
    if (err) {
      console.log('Ошибка при создании администратора:', err);
    } else {
      console.log('Администратор Денис создан');
    }
  });
  
  // Создание тестового диспетчера
  const dispatcherPassword = bcrypt.hashSync('dispatcher123', 10);
  db.run(`INSERT OR IGNORE INTO users (name, email, password, role, permissions) 
          VALUES (?, ?, ?, ?, ?)`, 
          ['Диспетчер', 'dispatcher@example.com', dispatcherPassword, 'dispatcher', JSON.stringify({
            create_ticket: true,
            set_deadline: true,
            export: true,
            reopen_ticket: true,
            set_awaiting: true
          })], function(err) {
    if (err) console.log('Ошибка при создании диспетчера:', err);
  });
  
  // Создание тестового инженера
  const engineerPassword = bcrypt.hashSync('engineer123', 10);
  db.run(`INSERT OR IGNORE INTO users (name, email, password, role, permissions) 
          VALUES (?, ?, ?, ?, ?)`, 
          ['Инженер', 'engineer@example.com', engineerPassword, 'engineer', JSON.stringify({
            accept_ticket: true,
            add_act: true,
            close_ticket: true,
            set_awaiting: true,
            set_ordered_part: true
          })], function(err) {
    if (err) console.log('Ошибка при создании инженера:', err);
  });
});

// Настройка загрузки файлов
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, 'uploads/');
  },
  filename: (req, file, cb) => {
    cb(null, Date.now() + '-' + Math.round(Math.random() * 1E9) + path.extname(file.originalname));
  }
});
const upload = multer({ 
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/') || file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Разрешены только изображения и PDF!'), false);
    }
  }
});

// Middleware для проверки аутентификации
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  
  if (!token) {
    return res.status(401).json({ error: 'Токен доступа отсутствует' });
  }
  
  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: 'Недействительный токен' });
    req.user = user;
    next();
  });
};

// Middleware для проверки прав доступа
const checkPermissions = (requiredPermission) => {
  return (req, res, next) => {
    db.get('SELECT permissions FROM users WHERE id = ?', [req.user.id], (err, row) => {
      if (err) return res.status(500).json({ error: err.message });
      if (!row) return res.status(404).json({ error: 'Пользователь не найден' });
      
      const permissions = JSON.parse(row.permissions);
      
      if (permissions.all || permissions[requiredPermission]) {
        next();
      } else {
        res.status(403).json({ error: 'Недостаточно прав' });
      }
    });
  };
};

// Маршруты аутентификации
app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  
  if (!email || !password) {
    return res.status(400).json({ error: 'Email и пароль обязательны' });
  }
  
  db.get('SELECT * FROM users WHERE email = ?', [email], async (err, user) => {
    if (err) return res.status(500).json({ error: 'Ошибка базы данных' });
    if (!user) return res.status(400).json({ error: 'Пользователь не найден' });
    
    if (await bcrypt.compare(password, user.password)) {
      const permissions = JSON.parse(user.permissions);
      const token = jwt.sign(
        { 
          id: user.id, 
          email: user.email, 
          name: user.name,
          role: user.role 
        }, 
        JWT_SECRET, 
        { expiresIn: '24h' }
      );
      
      res.json({ 
        token, 
        user: { 
          id: user.id, 
          name: user.name, 
          email: user.email, 
          role: user.role,
          permissions 
        } 
      });
    } else {
      res.status(400).json({ error: 'Неверный пароль' });
    }
  });
});

// Маршруты для управления заявками
app.get('/api/tickets', authenticateToken, (req, res) => {
  const { status, sort = 'newest' } = req.query;
  let query = `SELECT t.*, u.name as creator_name, a.name as assigned_name 
               FROM tickets t 
               LEFT JOIN users u ON t.creator_id = u.id 
               LEFT JOIN users a ON t.assigned_to = a.id`;
  
  if (status && status !== 'all') {
    query += ` WHERE t.status = '${status}'`;
  }
  
  if (sort === 'newest') {
    query += ` ORDER BY t.created_at DESC`;
  } else if (sort === 'oldest') {
    query += ` ORDER BY t.created_at ASC`;
  } else if (sort === 'deadline') {
    query += ` ORDER BY t.deadline ASC`;
  }
  
  db.all(query, (err, tickets) => {
    if (err) return res.status(500).json({ error: err.message });
    
    // Помечаем просроченные заявки
    const now = new Date();
    const ticketsWithOverdue = tickets.map(ticket => ({
      ...ticket,
      isOverdue: ticket.deadline && new Date(ticket.deadline) < now && ticket.status !== 'closed'
    }));
    
    res.json(ticketsWithOverdue);
  });
});

app.get('/api/tickets/:id', authenticateToken, (req, res) => {
  const ticketId = req.params.id;
  
  db.get(`SELECT t.*, u.name as creator_name, a.name as assigned_name 
          FROM tickets t 
          LEFT JOIN users u ON t.creator_id = u.id 
          LEFT JOIN users a ON t.assigned_to = a.id 
          WHERE t.id = ?`, [ticketId], (err, ticket) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!ticket) return res.status(404).json({ error: 'Заявка не найдена' });
    
    // Проверяем просроченность
    const now = new Date();
    ticket.isOverdue = ticket.deadline && new Date(ticket.deadline) < now && ticket.status !== 'closed';
    
    res.json(ticket);
  });
});

app.post('/api/tickets', authenticateToken, checkPermissions('create_ticket'), (req, res) => {
  const { title, description, priority, category, deadline, company } = req.body;
  
  if (!title) {
    return res.status(400).json({ error: 'Заголовок обязателен' });
  }
  
  db.run(`INSERT INTO tickets (title, description, priority, category, company, creator_id, deadline) 
          VALUES (?, ?, ?, ?, ?, ?, ?)`, 
          [title, description, priority || 'medium', category, company || 'Сервионика', req.user.id, deadline], function(err) {
    if (err) {
      console.error('Ошибка при создании заявки:', err);
      return res.status(500).json({ error: err.message });
    }
    
    res.status(201).json({ 
      message: 'Заявка успешно создана', 
      ticketId: this.lastID 
    });
  });
});

app.put('/api/tickets/:id', authenticateToken, (req, res) => {
  const { status, assigned_to, priority, ordered_part } = req.body;
  
  db.get('SELECT permissions FROM users WHERE id = ?', [req.user.id], (err, row) => {
    if (err) return res.status(500).json({ error: err.message });
    
    const permissions = JSON.parse(row.permissions);
    const canManage = permissions.all || permissions.ticket_manage;
    const canClose = permissions.all || permissions.close_ticket;
    const canReopen = permissions.all || permissions.reopen_ticket;
    const canSetAwaiting = permissions.all || permissions.set_awaiting;
    const canSetOrderedPart = permissions.all || permissions.set_ordered_part;
    
    if (status === 'closed' && !canClose) {
      return res.status(403).json({ error: 'Недостаточно прав для закрытия заявки' });
    }
    
    if (status === 'open' && !canReopen && req.body.status !== 'awaiting') {
      return res.status(403).json({ error: 'Недостаточно прав для возобновления заявки' });
    }
    
    if (status === 'awaiting' && !canSetAwaiting) {
      return res.status(403).json({ error: 'Недостаточно прав для установки статуса ожидания' });
    }
    
    if (ordered_part && !canSetOrderedPart) {
      return res.status(403).json({ error: 'Недостаточно прав для указания запчасти' });
    }
    
    let updateQuery = `UPDATE tickets SET updated_at = CURRENT_TIMESTAMP`;
    let params = [];
    
    if (status) {
      updateQuery += `, status = ?`;
      params.push(status);
    }
    
    if (assigned_to) {
      updateQuery += `, assigned_to = ?`;
      params.push(assigned_to);
    }
    
    if (priority) {
      updateQuery += `, priority = ?`;
      params.push(priority);
    }
    
    if (ordered_part !== undefined) {
      updateQuery += `, ordered_part = ?`;
      params.push(ordered_part);
    }
    
    updateQuery += ` WHERE id = ?`;
    params.push(req.params.id);
    
    db.run(updateQuery, params, function(err) {
      if (err) return res.status(500).json({ error: err.message });
      
      res.json({ message: 'Заявка обновлена' });
    });
  });
});

// Комментарии
app.get('/api/tickets/:id/comments', authenticateToken, (req, res) => {
  const ticketId = req.params.id;
  
  db.all(`SELECT c.*, u.name as user_name 
          FROM comments c 
          JOIN users u ON c.user_id = u.id 
          WHERE c.ticket_id = ? 
          ORDER BY c.created_at DESC`, [ticketId], (err, comments) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(comments);
  });
});

app.post('/api/tickets/:id/comments', authenticateToken, (req, res) => {
  const ticketId = req.params.id;
  const { comment } = req.body;
  
  if (!comment) {
    return res.status(400).json({ error: 'Комментарий не может быть пустым' });
  }
  
  db.run(`INSERT INTO comments (ticket_id, user_id, comment) 
          VALUES (?, ?, ?)`, 
          [ticketId, req.user.id, comment], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    
    res.status(201).json({ 
      message: 'Комментарий добавлен', 
      commentId: this.lastID 
    });
  });
});

// Удаление завершенных заявок
app.delete('/api/tickets/completed', authenticateToken, checkPermissions('delete_tickets'), (req, res) => {
  db.run('DELETE FROM tickets WHERE status = ?', ['closed'], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    
    res.json({ 
      message: `Удалено ${this.changes} завершенных заявок`,
      deletedCount: this.changes
    });
  });
});

// Удаление конкретной заявки
app.delete('/api/tickets/:id', authenticateToken, checkPermissions('delete_tickets'), (req, res) => {
  db.run('DELETE FROM tickets WHERE id = ?', [req.params.id], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    
    if (this.changes === 0) {
      return res.status(404).json({ error: 'Заявка не найдена' });
    }
    
    res.json({ message: 'Заявка удалена' });
  });
});

// Загрузка актов выполненных работ
app.post('/api/tickets/:id/acts', authenticateToken, checkPermissions('add_act'), upload.single('act'), (req, res) => {
  const ticketId = req.params.id;
  const file = req.file;
  
  if (!file) {
    return res.status(400).json({ error: 'Файл не загружен' });
  }
  
  db.run(`INSERT INTO attachments (ticket_id, filename, original_name, path, type) 
          VALUES (?, ?, ?, ?, 'act')`, 
          [ticketId, file.filename, file.originalname, file.path], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    
    res.json({ message: 'Акт выполненных работ загружен', file: file.filename });
  });
});

// Получение вложений для заявки
app.get('/api/tickets/:id/attachments', authenticateToken, (req, res) => {
  const ticketId = req.params.id;
  
  db.all(`SELECT * FROM attachments WHERE ticket_id = ? ORDER BY uploaded_at DESC`, 
         [ticketId], (err, attachments) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(attachments);
  });
});

// Скачивание прикрепленного файла
app.get('/api/attachments/:id/download', authenticateToken, (req, res) => {
  const attachmentId = req.params.id;
  
  db.get('SELECT * FROM attachments WHERE id = ?', [attachmentId], (err, attachment) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!attachment) return res.status(404).json({ error: 'Файл не найден' });
    
    try {
      res.download(attachment.path, attachment.original_name);
    } catch (error) {
      res.status(500).json({ error: 'Ошибка скачивания файла' });
    }
  });
});

app.get('/api/tickets/export', authenticateToken, checkPermissions('export'), (req, res) => {
  db.all(`SELECT t.*, u.name as creator_name, a.name as assigned_name 
          FROM tickets t 
          LEFT JOIN users u ON t.creator_id = u.id 
          LEFT JOIN users a ON t.assigned_to = a.id`, (err, tickets) => {
    if (err) return res.status(500).json({ error: err.message });
    
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Заявки');
    
    worksheet.columns = [
      { header: 'ID', key: 'id', width: 10 },
      { header: 'Заголовок', key: 'title', width: 30 },
      { header: 'Описание', key: 'description', width: 50 },
      { header: 'Статус', key: 'status', width: 15 },
      { header: 'Приоритет', key: 'priority', width: 15 },
      { header: 'Категория', key: 'category', width: 20 },
      { header: 'Компания', key: 'company', width: 20 },
      { header: 'Заказанная запчасть', key: 'ordered_part', width: 30 },
      { header: 'Создатель', key: 'creator_name', width: 20 },
      { header: 'Исполнитель', key: 'assigned_name', width: 20 },
      { header: 'Крайний срок', key: 'deadline', width: 20 },
      { header: 'Дата создания', key: 'created_at', width: 20 },
      { header: 'Дата обновления', key: 'updated_at', width: 20 }
    ];
    
    tickets.forEach(ticket => {
      worksheet.addRow(ticket);
    });
    
    worksheet.getRow(1).eachCell((cell) => {
      cell.font = { bold: true };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFE0E0E0' }
      };
    });
    
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=tickets.xlsx');
    
    workbook.xlsx.write(res)
      .then(() => {
        res.end();
      })
      .catch(error => {
        res.status(500).json({ error: error.message });
      });
  });
});

// Маршруты для управления пользователями
app.get('/api/users', authenticateToken, checkPermissions('user_manage'), (req, res) => {
  db.all('SELECT id, name, email, role, permissions, created_at FROM users', (err, users) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(users);
  });
});

app.post('/api/users', authenticateToken, checkPermissions('user_manage'), async (req, res) => {
  try {
    const { name, email, password, role, permissions } = req.body;
    
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Все поля обязательны для заполнения' });
    }
    
    const hashedPassword = await bcrypt.hash(password, 10);
    
    db.run('INSERT INTO users (name, email, password, role, permissions) VALUES (?, ?, ?, ?, ?)', 
           [name, email, hashedPassword, role, JSON.stringify(permissions)], function(err) {
      if (err) {
        return res.status(400).json({ error: 'Пользователь с таким email уже существует' });
      }
      
      res.status(201).json({ 
        message: 'Пользователь успешно создан', 
        userId: this.lastID 
      });
    });
  } catch (error) {
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

app.put('/api/users/:id', authenticateToken, checkPermissions('user_manage'), (req, res) => {
  const { name, email, role, permissions } = req.body;
  
  db.run('UPDATE users SET name = ?, email = ?, role = ?, permissions = ? WHERE id = ?', 
         [name, email, role, JSON.stringify(permissions), req.params.id], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ message: 'Пользователь обновлен' });
  });
});

app.delete('/api/users/:id', authenticateToken, checkPermissions('user_manage'), (req, res) => {
  db.run('DELETE FROM users WHERE id = ?', [req.params.id], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ message: 'Пользователь удален' });
  });
});

// Главная страница
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'frontend', 'index.html'));
});

// Запуск сервера
app.listen(PORT, () => {
  console.log(`✅ Сервисдеск запущен на http://localhost:${PORT}`);
  console.log(`👤 Администратор: denis@example.com / admin123`);
  console.log(`📞 Диспетчер: dispatcher@example.com / dispatcher123`);
  console.log(`🔧 Инженер: engineer@example.com / engineer123`);
  console.log(`💾 База данных: ./database/tickets.db`);
  console.log(`📁 Загрузки файлов: ./uploads/`);
});
