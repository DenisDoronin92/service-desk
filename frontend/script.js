let currentUser = null;
let authToken = null;
let allTickets = [];
let allUsers = [];
let currentTicketId = null;
let currentCategory = 'all';

// Проверка аутентификации при загрузке
document.addEventListener('DOMContentLoaded', function() {
    const savedToken = localStorage.getItem('authToken');
    const savedUser = localStorage.getItem('user');
    
    if (savedToken && savedUser) {
        authToken = savedToken;
        currentUser = JSON.parse(savedUser);
        showMainPage();
        loadDashboard();
    } else {
        showLoginPage();
    }
});

// Функции для переключения страниц
function showLoginPage() {
    document.getElementById('login-page').classList.remove('hidden');
    document.getElementById('main-page').classList.add('hidden');
}

function showMainPage() {
    document.getElementById('login-page').classList.add('hidden');
    document.getElementById('main-page').classList.remove('hidden');
    
    document.getElementById('user-name').textContent = currentUser.name;
    document.getElementById('user-role').textContent = getRoleText(currentUser.role);
    
    updateUIForPermissions();
}

function updateUIForPermissions() {
    const canManageUsers = currentUser.role === 'admin' || currentUser.permissions.all;
    document.getElementById('admin-btn').classList.toggle('hidden', !canManageUsers);
    
    const canCreateTickets = currentUser.permissions.create_ticket || currentUser.permissions.all;
    document.getElementById('create-ticket-btn').classList.toggle('hidden', !canCreateTickets);
    
    const canExport = currentUser.permissions.export || currentUser.permissions.all;
    document.getElementById('export-btn').classList.toggle('hidden', !canExport);
    
    const canDeleteTickets = currentUser.permissions.delete_tickets || currentUser.permissions.all;
    document.getElementById('delete-tickets-btn').classList.toggle('hidden', !canDeleteTickets);
    
    const canSetDeadline = currentUser.permissions.set_deadline || currentUser.permissions.all;
    document.getElementById('deadline-field').style.display = canSetDeadline ? 'block' : 'none';
}

// Бургер меню
function toggleMenu() {
    const menu = document.getElementById('main-nav');
    const burger = document.querySelector('.burger-menu');
    menu.classList.toggle('active');
    burger.classList.toggle('active');
}

// Функции для переключения разделов
function showSection(sectionId) {
    document.querySelectorAll('.section').forEach(section => {
        section.classList.add('hidden');
    });
    
    document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    
    const activeBtn = document.querySelector(`[onclick="showSection('${sectionId}')"]`);
    if (activeBtn) {
        activeBtn.classList.add('active');
    }
    
    document.getElementById(sectionId).classList.remove('hidden');
    
    if (sectionId === 'dashboard') {
        loadDashboard();
    } else if (sectionId === 'tickets-list') {
        loadTickets();
    } else if (sectionId === 'users') {
        loadUsers();
    }
    
    // Закрываем меню на мобильных
    if (window.innerWidth <= 768) {
        toggleMenu();
    }
}

// API функции
async function apiRequest(url, options = {}) {
    const defaultOptions = {
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authToken}`
        }
    };
    
    const mergedOptions = { ...defaultOptions, ...options };
    
    try {
        const response = await fetch(url, mergedOptions);
        const data = await response.json();
        
        if (!response.ok) {
            throw new Error(data.error || 'Ошибка сервера');
        }
        
        return data;
    } catch (error) {
        console.error('API Error:', error);
        throw error;
    }
}

// Аутентификация
async function login() {
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;
    const errorDiv = document.getElementById('login-error');
    
    try {
        const response = await fetch('/api/login', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ email, password })
        });
        
        const data = await response.json();
        
        if (!response.ok) {
            throw new Error(data.error);
        }
        
        authToken = data.token;
        currentUser = data.user;
        
        localStorage.setItem('authToken', authToken);
        localStorage.setItem('user', JSON.stringify(currentUser));
        
        showMainPage();
        loadDashboard();
        
    } catch (error) {
        errorDiv.textContent = error.message;
    }
}

function logout() {
    localStorage.removeItem('authToken');
    localStorage.removeItem('user');
    authToken = null;
    currentUser = null;
    showLoginPage();
}

// Управление заявками
async function createTicket() {
    const title = document.getElementById('ticket-title').value;
    const description = document.getElementById('ticket-description').value;
    const priority = document.getElementById('ticket-priority').value;
    const category = document.getElementById('ticket-category').value;
    const company = document.getElementById('ticket-company').value;
    const deadline = document.getElementById('ticket-deadline').value;
    const photos = document.getElementById('ticket-photos').files;
    
    if (!title || !company) {
        alert('Заголовок и компания обязательны');
        return;
    }
    
    try {
        const ticketData = await apiRequest('/api/tickets', {
            method: 'POST',
            body: JSON.stringify({ 
                title, 
                description, 
                priority, 
                category,
                company,
                deadline: deadline || null
            })
        });
        
        if (photos.length > 0) {
            const formData = new FormData();
            for (let i = 0; i < photos.length; i++) {
                formData.append('photos', photos[i]);
            }
            
            await fetch(`/api/tickets/${ticketData.ticketId}/attachments`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${authToken}`
                },
                body: formData
            });
        }
        
        alert('Заявка успешно создана!');
        document.getElementById('ticket-title').value = '';
        document.getElementById('ticket-description').value = '';
        document.getElementById('ticket-deadline').value = '';
        document.getElementById('ticket-photos').value = '';
        
        showSection('tickets-list');
        
    } catch (error) {
        alert('Ошибка при создании заявки: ' + error.message);
    }
}

// Загрузка и отображение заявок
async function loadTickets() {
    try {
        const status = document.getElementById('status-filter').value;
        const sort = document.getElementById('ticket-sort').value;
        
        const tickets = await apiRequest(`/api/tickets?status=${status}&sort=${sort}`);
        allTickets = tickets;
        displayTickets(tickets);
    } catch (error) {
        console.error('Ошибка загрузки заявок:', error);
    }
}

async function loadDashboard() {
    try {
        const sort = document.getElementById('dashboard-sort').value;
        const tickets = await apiRequest(`/api/tickets?status=all&sort=${sort}`);
        allTickets = tickets;
        updateDashboardStats(tickets);
        filterDashboardTickets(currentCategory);
    } catch (error) {
        console.error('Ошибка загрузки дашборда:', error);
    }
}

function updateDashboardStats(tickets) {
    const openTickets = tickets.filter(t => t.status === 'open').length;
    const inProgressTickets = tickets.filter(t => t.status === 'in-progress').length;
    const closedTickets = tickets.filter(t => t.status === 'closed').length;
    const awaitingTickets = tickets.filter(t => t.status === 'awaiting').length;
    const overdueTickets = tickets.filter(t => t.isOverdue).length;

    document.getElementById('open-tickets').textContent = openTickets;
    document.getElementById('in-progress-tickets').textContent = inProgressTickets;
    document.getElementById('closed-tickets').textContent = closedTickets;
    document.getElementById('awaiting-tickets').textContent = awaitingTickets;
    document.getElementById('overdue-tickets').textContent = overdueTickets;

    document.getElementById('count-all').textContent = tickets.length;
    document.getElementById('count-open').textContent = openTickets;
    document.getElementById('count-in-progress').textContent = inProgressTickets;
    document.getElementById('count-awaiting').textContent = awaitingTickets;
    document.getElementById('count-closed').textContent = closedTickets;
    document.getElementById('count-overdue').textContent = overdueTickets;
}

function filterDashboardTickets(category) {
    currentCategory = category;
    
    // Обновляем активную кнопку категории
    document.querySelectorAll('.category-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    document.querySelector(`.category-btn[onclick="filterDashboardTickets('${category}')"]`).classList.add('active');
    
    let filteredTickets = allTickets;
    
    if (category === 'open') {
        filteredTickets = allTickets.filter(t => t.status === 'open');
    } else if (category === 'in-progress') {
        filteredTickets = allTickets.filter(t => t.status === 'in-progress');
    } else if (category === 'awaiting') {
        filteredTickets = allTickets.filter(t => t.status === 'awaiting');
    } else if (category === 'closed') {
        filteredTickets = allTickets.filter(t => t.status === 'closed');
    } else if (category === 'overdue') {
        filteredTickets = allTickets.filter(t => t.isOverdue);
    }
    
    displayTickets(filteredTickets, 'dashboard-tickets-container');
}

function displayTickets(tickets, containerId = 'tickets-container') {
    const container = document.getElementById(containerId);
    
    if (tickets.length === 0) {
        container.innerHTML = '<div class="text-center">Заявки не найдены</div>';
        return;
    }
    
    container.innerHTML = tickets.map(ticket => {
        const statusClass = ticket.isOverdue ? 'overdue' : ticket.status;
        return `
            <div class="ticket-card ${statusClass}" onclick="openTicketDetail(${ticket.id})">
                <div class="ticket-header">
                    <div class="ticket-title">#${ticket.id} - ${ticket.title}</div>
                    <div class="status-badge status-${ticket.status} ${ticket.isOverdue ? 'status-overdue' : ''}">
                        ${getStatusText(ticket.status)}${ticket.isOverdue ? ' (Просрочена)' : ''}
                    </div>
                </div>
                
                <div class="ticket-meta">
                    <span><i class="fas fa-building"></i> ${ticket.company}</span>
                    <span><i class="fas fa-user"></i> ${ticket.creator_name}</span>
                    <span>
                        <i class="fas fa-bolt"></i> 
                        <span class="priority-badge priority-${ticket.priority}">
                            ${getPriorityText(ticket.priority)}
                        </span>
                    </span>
                    ${ticket.deadline ? `
                    <span><i class="fas fa-clock"></i> ${new Date(ticket.deadline).toLocaleDateString()}</span>
                    ` : ''}
                    <span><i class="fas fa-calendar"></i> ${new Date(ticket.created_at).toLocaleDateString()}</span>
                </div>
            </div>
        `;
    }).join('');
}

// Детали заявки
async function openTicketDetail(ticketId) {
    try {
        const ticket = await apiRequest(`/api/tickets/${ticketId}`);
        currentTicketId = ticketId;
        
        // Заполняем информацию о заявке
        document.getElementById('detail-title').textContent = `#${ticket.id} - ${ticket.title}`;
        document.getElementById('detail-status').textContent = getStatusText(ticket.status);
        document.getElementById('detail-status').className = `status-badge status-${ticket.status} ${ticket.isOverdue ? 'status-overdue' : ''}`;
        
        document.getElementById('detail-description').textContent = ticket.description || 'Нет описания';
        
        // Мета информация
        const metaHtml = `
            <span><i class="fas fa-building"></i> Компания: ${ticket.company}</span>
            <span><i class="fas fa-user"></i> Создал: ${ticket.creator_name}</span>
            <span><i class="fas fa-bolt"></i> Приоритет: ${getPriorityText(ticket.priority)}</span>
            ${ticket.assigned_to ? `<span><i class="fas fa-user-check"></i> Исполнитель: ${ticket.assigned_name || 'Не назначен'}</span>` : ''}
            ${ticket.deadline ? `<span><i class="fas fa-clock"></i> Срок: ${new Date(ticket.deadline).toLocaleDateString()}</span>` : ''}
            <span><i class="fas fa-calendar"></i> Создана: ${new Date(ticket.created_at).toLocaleDateString()}</span>
        `;
        document.getElementById('detail-meta').innerHTML = metaHtml;
        
        // Заказанная запчасть
        const orderedPartContainer = document.getElementById('detail-ordered-part');
        if (ticket.ordered_part) {
            orderedPartContainer.innerHTML = `
                <div class="ordered-part">
                    <h4>Заказанная запчасть:</h4>
                    <div class="ordered-part-content">
                        <span class="ordered-part-text">${ticket.ordered_part}</span>
                    </div>
                </div>
            `;
            orderedPartContainer.classList.remove('hidden');
        } else {
            orderedPartContainer.classList.add('hidden');
        }
        
        // Действия
        const actionsHtml = generateTicketActions(ticket);
        document.getElementById('detail-actions').innerHTML = actionsHtml;
        
        // Загружаем комментарии
        await loadComments(ticketId);
        
        // Показываем раздел с деталями
        showSection('ticket-detail');
        
    } catch (error) {
        alert('Ошибка загрузки заявки: ' + error.message);
    }
}

function generateTicketActions(ticket) {
    let actions = '';
    
    if ((currentUser.role === 'engineer' || currentUser.permissions.all) && ticket.status === 'open') {
        actions += `
            <button class="action-btn btn-primary" onclick="updateTicketStatus(${ticket.id}, 'in-progress')">
                <i class="fas fa-play"></i> Принять в работу
            </button>
        `;
    }
    
    if ((currentUser.role === 'engineer' || currentUser.permissions.all) && ticket.status === 'in-progress') {
        actions += `
            <button class="action-btn btn-success" onclick="updateTicketStatus(${ticket.id}, 'closed')">
                <i class="fas fa-check"></i> Закрыть
            </button>
        `;
    }

    if ((currentUser.permissions.set_awaiting || currentUser.permissions.all) && (ticket.status === 'in-progress' || ticket.status === 'open')) {
        actions += `
            <button class="action-btn btn-info" onclick="updateTicketStatus(${ticket.id}, 'awaiting')">
                <i class="fas fa-pause"></i> В ожидание
            </button>
        `;
    }

    if ((currentUser.permissions.set_ordered_part || currentUser.permissions.all) && !ticket.ordered_part && (ticket.status === 'in-progress' || ticket.status === 'awaiting')) {
        actions += `
            <button class="action-btn btn-secondary" onclick="showOrderedPartModal(${ticket.id})">
                <i class="fas fa-cog"></i> Указать запчасть
            </button>
        `;
    }

    if ((currentUser.permissions.reopen_ticket || currentUser.permissions.all) && ticket.status === 'closed') {
        actions += `
            <button class="action-btn btn-info" onclick="updateTicketStatus(${ticket.id}, 'open')">
                <i class="fas fa-undo"></i> Возобновить
            </button>
        `;
    }

    if ((currentUser.permissions.reopen_ticket || currentUser.permissions.all) && ticket.status === 'awaiting') {
        actions += `
            <button class="action-btn btn-primary" onclick="updateTicketStatus(${ticket.id}, 'in-progress')">
                <i class="fas fa-play"></i> Возобновить работу
            </button>
        `;
    }
    
    if ((currentUser.permissions.delete_tickets || currentUser.permissions.all) && ticket.status === 'closed') {
        actions += `
            <button class="action-btn btn-danger" onclick="deleteTicket(${ticket.id})">
                <i class="fas fa-trash"></i> Удалить заявку
            </button>
        `;
    }
    
    return actions || '<p>Действия недоступны</p>';
}

// Комментарии
async function loadComments(ticketId) {
    try {
        const comments = await apiRequest(`/api/tickets/${ticketId}/comments`);
        const container = document.getElementById('comments-list');
        
        if (comments.length === 0) {
            container.innerHTML = '<p>Комментариев пока нет</p>';
            return;
        }
        
        container.innerHTML = comments.map(comment => `
            <div class="comment-item">
                <div class="comment-header">
                    <span class="comment-author">${comment.user_name}</span>
                    <span class="comment-date">${new Date(comment.created_at).toLocaleString()}</span>
                </div>
                <div class="comment-text">${comment.comment}</div>
            </div>
        `).join('');
    } catch (error) {
        console.error('Ошибка загрузки комментариев:', error);
        document.getElementById('comments-list').innerHTML = '<p>Ошибка загрузки комментариев</p>';
    }
}

async function addComment() {
    const commentText = document.getElementById('comment-text').value;
    
    if (!commentText) {
        alert('Введите текст комментария');
        return;
    }
    
    try {
        await apiRequest(`/api/tickets/${currentTicketId}/comments`, {
            method: 'POST',
            body: JSON.stringify({ comment: commentText })
        });
        
        document.getElementById('comment-text').value = '';
        await loadComments(currentTicketId);
        
    } catch (error) {
        alert('Ошибка добавления комментария: ' + error.message);
    }
}

// Обновление статуса заявки
async function updateTicketStatus(ticketId, status) {
    try {
        await apiRequest(`/api/tickets/${ticketId}`, {
            method: 'PUT',
            body: JSON.stringify({ status })
        });
        
        alert('Статус заявки обновлен');
        await openTicketDetail(ticketId); // Перезагружаем детали заявки
        
    } catch (error) {
        alert('Ошибка обновления статуса: ' + error.message);
    }
}

// Управление заказанными запчастями
function showOrderedPartModal(ticketId) {
    currentTicketId = ticketId;
    document.getElementById('ordered-part-input').value = '';
    document.getElementById('ordered-part-modal').classList.remove('hidden');
}

async function saveOrderedPart() {
    const orderedPart = document.getElementById('ordered-part-input').value;
    
    if (!orderedPart) {
        alert('Введите наименование запчасти');
        return;
    }
    
    try {
        await apiRequest(`/api/tickets/${currentTicketId}`, {
            method: 'PUT',
            body: JSON.stringify({ ordered_part: orderedPart })
        });
        
        alert('Заказанная запчасть сохранена');
        closeModal('ordered-part-modal');
        await openTicketDetail(currentTicketId);
        
    } catch (error) {
        alert('Ошибка сохранения запчасти: ' + error.message);
    }
}

// Удаление заявки
async function deleteTicket(ticketId) {
    if (!confirm('Вы уверены, что хотите удалить эту заявку?')) {
        return;
    }
    
    try {
        await apiRequest(`/api/tickets/${ticketId}`, {
            method: 'DELETE'
        });
        
        alert('Заявка удалена');
        showSection('tickets-list');
        loadTickets();
        
    } catch (error) {
        alert('Ошибка удаления заявки: ' + error.message);
    }
}

async function deleteCompletedTickets() {
    if (!confirm('Вы уверены, что хотите удалить ВСЕ завершенные заявки? Это действие нельзя отменить.')) {
        return;
    }
    
    try {
        const result = await apiRequest('/api/tickets/completed', {
            method: 'DELETE'
        });
        
        alert(`Удалено ${result.deletedCount} завершенных заявок`);
        loadTickets();
        loadDashboard();
    } catch (error) {
        alert('Ошибка удаления заявок: ' + error.message);
    }
}

// Фильтрация заявок
function filterTickets() {
    const searchText = document.getElementById('ticket-search').value.toLowerCase();
    
    if (!searchText) {
        displayTickets(allTickets);
        return;
    }
    
    const filteredTickets = allTickets.filter(ticket =>
        ticket.title.toLowerCase().includes(searchText) ||
        (ticket.description && ticket.description.toLowerCase().includes(searchText)) ||
        ticket.creator_name.toLowerCase().includes(searchText) ||
        ticket.company.toLowerCase().includes(searchText) ||
        (ticket.ordered_part && ticket.ordered_part.toLowerCase().includes(searchText))
    );
    
    displayTickets(filteredTickets);
}

// Управление пользователями
async function loadUsers() {
    try {
        const users = await apiRequest('/api/users');
        allUsers = users;
        displayUsers(users);
    } catch (error) {
        alert('Ошибка загрузки пользователей: ' + error.message);
    }
}

function displayUsers(users) {
    const container = document.getElementById('users-container');
    
    container.innerHTML = users.map(user => `
        <div class="ticket-card">
            <div class="ticket-header">
                <div class="ticket-title">${user.name}</div>
                <div class="status-badge">${getRoleText(user.role)}</div>
            </div>
            
            <div class="ticket-meta">
                <span><i class="fas fa-envelope"></i> ${user.email}</span>
                <span><i class="fas fa-calendar"></i> Зарегистрирован: ${new Date(user.created_at).toLocaleDateString()}</span>
            </div>
            
            <div class="ticket-actions">
                <button class="action-btn btn-warning" onclick="editUser(${user.id})">
                    <i class="fas fa-edit"></i> Редактировать
                </button>
                ${user.id !== currentUser.id ? `
                <button class="action-btn btn-danger" onclick="deleteUser(${user.id})">
                    <i class="fas fa-trash"></i> Удалить
                </button>
                ` : ''}
            </div>
        </div>
    `).join('');
}

function showAddUserModal() {
    document.getElementById('add-user-modal').classList.remove('hidden');
}

function closeModal(modalId) {
    document.getElementById(modalId).classList.add('hidden');
}

async function addUser() {
    const name = document.getElementById('new-user-name').value;
    const email = document.getElementById('new-user-email').value;
    const password = document.getElementById('new-user-password').value;
    const role = document.getElementById('new-user-role').value;
    
    if (!name || !email || !password) {
        alert('Все поля обязательны для заполнения');
        return;
    }
    
    if (password.length < 6) {
        alert('Пароль должен содержать минимум 6 символов');
        return;
    }
    
    try {
        let permissions = {};
        if (role === 'dispatcher') {
            permissions = { 
                create_ticket: true, 
                set_deadline: true, 
                export: true,
                reopen_ticket: true,
                set_awaiting: true
            };
        } else if (role === 'engineer') {
            permissions = { 
                accept_ticket: true, 
                add_act: true, 
                close_ticket: true,
                set_awaiting: true,
                set_ordered_part: true
            };
        } else if (role === 'admin') {
            permissions = { all: true };
        }
        
        await apiRequest('/api/users', {
            method: 'POST',
            body: JSON.stringify({ name, email, password, role, permissions })
        });
        
        alert('Пользователь успешно добавлен');
        closeModal('add-user-modal');
        loadUsers();
        
        document.getElementById('new-user-name').value = '';
        document.getElementById('new-user-email').value = '';
        document.getElementById('new-user-password').value = '';
        
    } catch (error) {
        alert('Ошибка добавления пользователя: ' + error.message);
    }
}

async function deleteUser(userId) {
    if (!confirm('Вы уверены, что хотите удалить этого пользователя?')) {
        return;
    }
    
    try {
        await apiRequest(`/api/users/${userId}`, {
            method: 'DELETE'
        });
        
        alert('Пользователь удален');
        loadUsers();
        
    } catch (error) {
        alert('Ошибка удаления пользователя: ' + error.message);
    }
}

// Экспорт в Excel
async function exportToExcel() {
    try {
        const response = await fetch('/api/tickets/export', {
            headers: {
                'Authorization': `Bearer ${authToken}`
            }
        });
        
        if (!response.ok) {
            throw new Error('Ошибка экспорта');
        }
        
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.style.display = 'none';
        a.href = url;
        a.download = 'tickets.xlsx';
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        
    } catch (error) {
        alert('Ошибка экспорта: ' + error.message);
    }
}

// Вспомогательные функции
function getStatusText(status) {
    const statusMap = {
        'open': 'Открыта',
        'in-progress': 'В работе',
        'closed': 'Закрыта',
        'awaiting': 'В ожидании'
    };
    return statusMap[status] || status;
}

function getPriorityText(priority) {
    const priorityMap = {
        'low': 'Низкий',
        'medium': 'Средний',
        'high': 'Высокий',
        'critical': 'Критический'
    };
    return priorityMap[priority] || priority;
}

function getRoleText(role) {
    const roleMap = {
        'admin': 'Администратор',
        'dispatcher': 'Диспетчер',
        'engineer': 'Инженер',
        'user': 'Пользователь'
    };
    return roleMap[role] || role;
}

// Функция для редактирования пользователя
function editUser(userId) {
    alert('Редактирование пользователя с ID: ' + userId + '\nЭта функция будет реализована в следующей версии');
}
