import { useMemo, useState } from 'react';
import {
  Bell,
  CheckCheck,
  Trash2,
  Search,
  MessageSquare,
  UserCheck,
  CheckCircle2,
  ShieldAlert,
  Info,
  ClipboardList,
  Clock3,
  Filter,
  Inbox,
} from 'lucide-react';

const initialNotifications = [
  {
    id: 1,
    title: 'New complaint submitted',
    message: 'Rahul Sharma submitted a new complaint: Computer Lab Systems Not Working.',
    category: 'Complaints',
    priority: 'High',
    time: '5 minutes ago',
    date: '13 Nov 2026',
    read: false,
    icon: ClipboardList,
    tone: 'purple',
  },
  {
    id: 2,
    title: 'Complaint awaiting verification',
    message: 'Complaint CLR-0056 is waiting for your verification.',
    category: 'Complaints',
    priority: 'High',
    time: '25 minutes ago',
    date: '13 Nov 2026',
    read: false,
    icon: MessageSquare,
    tone: 'orange',
  },
  {
    id: 3,
    title: 'Faculty assignment completed',
    message: 'CLR-0053 has been assigned to Dr. Priya Sharma (ISE).',
    category: 'Assignments',
    priority: 'Medium',
    time: '1 hour ago',
    date: '13 Nov 2026',
    read: false,
    icon: UserCheck,
    tone: 'blue',
  },
  {
    id: 4,
    title: 'Resolution submitted for review',
    message: 'Faculty submitted resolution details and supporting evidence for CLR-0052.',
    category: 'Resolutions',
    priority: 'Medium',
    time: '3 hours ago',
    date: '13 Nov 2026',
    read: true,
    icon: CheckCircle2,
    tone: 'green',
  },
  {
    id: 5,
    title: 'High-priority complaint alert',
    message: 'A high-priority complaint from the ECE department requires immediate attention.',
    category: 'System Alerts',
    priority: 'High',
    time: 'Yesterday',
    date: '12 Nov 2026',
    read: false,
    icon: ShieldAlert,
    tone: 'red',
  },
  {
    id: 6,
    title: 'Complaint marked as resolved',
    message: 'CLR-0051 has been successfully resolved and is ready for final review.',
    category: 'Resolutions',
    priority: 'Low',
    time: 'Yesterday',
    date: '12 Nov 2026',
    read: true,
    icon: CheckCircle2,
    tone: 'green',
  },
  {
    id: 7,
    title: 'New user registered',
    message: 'A new student account has been registered under the CSE department.',
    category: 'System Alerts',
    priority: 'Low',
    time: '2 days ago',
    date: '11 Nov 2026',
    read: true,
    icon: Info,
    tone: 'teal',
  },
];

const categoryOptions = [
  'All Notifications',
  'Unread',
  'Complaints',
  'Assignments',
  'Resolutions',
  'System Alerts',
];

function AdminNotifications() {
  const [notifications, setNotifications] = useState(initialNotifications);
  const [activeCategory, setActiveCategory] = useState('All Notifications');
  const [searchTerm, setSearchTerm] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('All Priorities');

  const unreadCount = notifications.filter((item) => !item.read).length;
  const readCount = notifications.length - unreadCount;
  const highPriorityCount = notifications.filter(
    (item) => item.priority === 'High',
  ).length;

  const filteredNotifications = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();

    return notifications.filter((item) => {
      const matchesCategory =
        activeCategory === 'All Notifications' ||
        (activeCategory === 'Unread' && !item.read) ||
        item.category === activeCategory;

      const matchesPriority =
        priorityFilter === 'All Priorities' || item.priority === priorityFilter;

      const matchesSearch =
        !query ||
        item.title.toLowerCase().includes(query) ||
        item.message.toLowerCase().includes(query) ||
        item.category.toLowerCase().includes(query);

      return matchesCategory && matchesPriority && matchesSearch;
    });
  }, [notifications, activeCategory, priorityFilter, searchTerm]);

  const markAsRead = (id) => {
    setNotifications((current) =>
      current.map((item) => (item.id === id ? { ...item, read: true } : item)),
    );
  };

  const markAllAsRead = () => {
    setNotifications((current) =>
      current.map((item) => ({ ...item, read: true })),
    );
  };

  const deleteNotification = (id) => {
    setNotifications((current) => current.filter((item) => item.id !== id));
  };

  const clearAllNotifications = () => {
    if (notifications.length === 0) return;
    const confirmed = window.confirm('Are you sure you want to clear all notifications?');
    if (confirmed) setNotifications([]);
  };

  return (
    <div className="admin-content an-page">
      <section className="an-heading">
        <div>
          <h1>Notifications</h1>
          <p>Stay updated on complaints, assignments, resolutions and system activity.</p>
        </div>
        <div className="an-heading-actions">
          <button
            type="button"
            className="an-secondary-button"
            onClick={markAllAsRead}
            disabled={unreadCount === 0}
          >
            <CheckCheck size={16} /> Mark all as read
          </button>
          <button
            type="button"
            className="an-danger-button"
            onClick={clearAllNotifications}
            disabled={notifications.length === 0}
          >
            <Trash2 size={16} /> Clear all
          </button>
        </div>
      </section>

      <section className="an-summary-grid" aria-label="Notification summary">
        <div className="an-summary-card">
          <div className="an-summary-icon purple"><Bell size={20} /></div>
          <span>Total Notifications</span>
          <strong>{notifications.length}</strong>
          <small>All received notifications</small>
        </div>
        <div className="an-summary-card">
          <div className="an-summary-icon orange"><Inbox size={20} /></div>
          <span>Unread</span>
          <strong>{unreadCount}</strong>
          <small>Require your attention</small>
        </div>
        <div className="an-summary-card">
          <div className="an-summary-icon green"><CheckCheck size={20} /></div>
          <span>Read</span>
          <strong>{readCount}</strong>
          <small>Already reviewed</small>
        </div>
        <div className="an-summary-card">
          <div className="an-summary-icon red"><ShieldAlert size={20} /></div>
          <span>High Priority</span>
          <strong>{highPriorityCount}</strong>
          <small>Important notifications</small>
        </div>
      </section>

      <section className="an-panel">
        <div className="an-panel-heading">
          <div>
            <h2>Recent Notifications</h2>
            <p>Review and manage your system notifications.</p>
          </div>
          <span className="an-record-count">{filteredNotifications.length} Records</span>
        </div>

        <div className="an-toolbar">
          <label className="an-search">
            <Search size={18} />
            <input
              type="search"
              placeholder="Search notifications..."
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
            />
          </label>
          <label className="an-priority-filter">
            <Filter size={16} />
            <select
              value={priorityFilter}
              onChange={(event) => setPriorityFilter(event.target.value)}
              aria-label="Filter by priority"
            >
              <option>All Priorities</option>
              <option>High</option>
              <option>Medium</option>
              <option>Low</option>
            </select>
          </label>
        </div>

        <div className="an-category-tabs" role="tablist" aria-label="Notification categories">
          {categoryOptions.map((category) => (
            <button
              type="button"
              role="tab"
              aria-selected={activeCategory === category}
              className={activeCategory === category ? 'active' : ''}
              key={category}
              onClick={() => setActiveCategory(category)}
            >
              {category}
              {category === 'Unread' && unreadCount > 0 && (
                <span className="an-tab-count">{unreadCount}</span>
              )}
            </button>
          ))}
        </div>

        <div className="an-notification-list">
          {filteredNotifications.length > 0 ? (
            filteredNotifications.map((notification) => {
              const Icon = notification.icon;
              return (
                <article
                  className={`an-notification-item ${notification.read ? 'is-read' : 'is-unread'}`}
                  key={notification.id}
                >
                  <div className={`an-notification-icon ${notification.tone}`}>
                    <Icon size={20} />
                  </div>
                  <div className="an-notification-body">
                    <div className="an-notification-title-row">
                      <h3>{notification.title}</h3>
                      {!notification.read && <span className="an-unread-dot" aria-label="Unread" />}
                    </div>
                    <p>{notification.message}</p>
                    <div className="an-notification-meta">
                      <span className="an-category-label">{notification.category}</span>
                      <span className={`an-priority-label ${notification.priority.toLowerCase()}`}>
                        {notification.priority} Priority
                      </span>
                      <span className="an-time-label"><Clock3 size={13} /> {notification.time}</span>
                      <span>{notification.date}</span>
                    </div>
                  </div>
                  <div className="an-notification-actions">
                    {!notification.read && (
                      <button
                        type="button"
                        className="an-mark-read"
                        onClick={() => markAsRead(notification.id)}
                      >
                        <CheckCheck size={15} /> Mark read
                      </button>
                    )}
                    <button
                      type="button"
                      className="an-delete-button"
                      onClick={() => deleteNotification(notification.id)}
                      aria-label={`Delete ${notification.title}`}
                      title="Delete notification"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </article>
              );
            })
          ) : (
            <div className="an-empty-state">
              <div><Bell size={28} /></div>
              <h3>No notifications found</h3>
              <p>There are no notifications matching your current filters.</p>
              <button
                type="button"
                onClick={() => {
                  setActiveCategory('All Notifications');
                  setSearchTerm('');
                  setPriorityFilter('All Priorities');
                }}
              >
                Clear filters
              </button>
            </div>
          )}
        </div>
      </section>
      <div className="an-info-note">
        <Info size={16} />
        These are sample frontend notifications. Live notifications will be connected to the database during backend integration.
      </div>
    </div>
  );
}

export default AdminNotifications;
