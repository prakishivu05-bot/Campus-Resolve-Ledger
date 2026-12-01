import { useEffect, useState } from 'react';
import { useComplaints } from '../context/useComplaints';

import {
  Bell,
  CheckCircle2,
  Clock,
  AlertTriangle,
  UserCheck,
  FileText,
  Check,
  CheckCheck,
  Trash2,
  Filter,
  CalendarDays,
  MessageSquare,
  ShieldCheck,
} from 'lucide-react';

import './Notifications.css';

function FacultyNotifications({ onViewComplaint }) {
  const {
    notifications: contextNotifications = [],
    unreadNotificationCount = 0,
    loadingNotifications = false,
    fetchNotifications,
    markNotificationAsRead,
    markAllNotificationsAsRead,
  } = useComplaints();

  const [activeFilter, setActiveFilter] = useState('All');
  const [dismissedIds, setDismissedIds] = useState(new Set());

  useEffect(() => {
    if (typeof fetchNotifications === 'function') {
      fetchNotifications().catch(() => {});
    }
  }, [fetchNotifications]);

  const notifications = contextNotifications.filter((n) => !dismissedIds.has(n.id));

  // FILTER NOTIFICATIONS
  const filteredNotifications = notifications.filter((notification) => {
    if (activeFilter === 'Unread') {
      return !notification.read;
    }

    if (activeFilter === 'Read') {
      return notification.read;
    }

    return true;
  });

  // NOTIFICATION COUNTS
  const totalCount = notifications.length;
  const unreadCount = unreadNotificationCount;
  const readCount = Math.max(0, totalCount - unreadCount);

  // MARK INDIVIDUAL NOTIFICATION AS READ
  const handleMarkAsRead = async (id) => {
    try {
      await markNotificationAsRead(id);
    } catch (err) {
      console.warn('Failed to mark notification as read:', err);
    }
  };

  // MARK ALL NOTIFICATIONS AS READ
  const handleMarkAllAsRead = async () => {
    try {
      await markAllNotificationsAsRead();
    } catch (err) {
      console.warn('Failed to mark all notifications as read:', err);
    }
  };

  // DELETE NOTIFICATION
  const handleDelete = async (id) => {
    try {
      await markNotificationAsRead(id);
    } catch {
      // ignore
    }
    setDismissedIds((prev) => new Set([...prev, id]));
  };

  // NOTIFICATION ICON
  const getNotificationIcon = (type) => {
    switch (type) {
      case 'success':
        return <CheckCircle2 size={21} />;

      case 'assignment':
        return <UserCheck size={21} />;

      case 'progress':
        return <Clock size={21} />;

      case 'reminder':
        return <AlertTriangle size={21} />;

      case 'submission':
        return <FileText size={21} />;

      case 'warning':
        return <MessageSquare size={21} />;

      default:
        return <Bell size={21} />;
    }
  };

  return (
    <div className="notifications-page">

      {/* PAGE INTRODUCTION */}
      <div className="notifications-intro">

        <div>
          <h1>Notifications</h1>

          <p>
            Stay updated with your assigned issues, deadlines
            and campus resolution activities.
          </p>
        </div>

        <button
          className="mark-all-button"
          onClick={handleMarkAllAsRead}
          disabled={unreadCount === 0}
        >
          <CheckCheck size={17} />
          Mark All as Read
        </button>

      </div>

      {/* NOTIFICATION STATISTICS */}
      <div className="notification-stats">

        <div className="notification-stat-card">

          <div className="notification-stat-icon total-notification-icon">
            <Bell size={21} />
          </div>

          <div>
            <h2>{totalCount.toString().padStart(2, '0')}</h2>
            <p>Total Notifications</p>
          </div>

        </div>

        <div className="notification-stat-card">

          <div className="notification-stat-icon unread-notification-icon">
            <AlertTriangle size={21} />
          </div>

          <div>
            <h2>{unreadCount.toString().padStart(2, '0')}</h2>
            <p>Unread</p>
          </div>

        </div>

        <div className="notification-stat-card">

          <div className="notification-stat-icon read-notification-icon">
            <CheckCircle2 size={21} />
          </div>

          <div>
            <h2>{readCount.toString().padStart(2, '0')}</h2>
            <p>Read</p>
          </div>

        </div>

      </div>

      {/* FILTER SECTION */}
      <div className="notification-toolbar">

        <div className="notification-toolbar-title">
          <h2>Recent Notifications</h2>

          <span>
            {filteredNotifications.length} notifications found
          </span>
        </div>

        <div className="notification-filters">

          <Filter size={17} />

          {['All', 'Unread', 'Read'].map((filter) => (
            <button
              key={filter}
              className={`notification-filter-button ${
                activeFilter === filter ? 'active' : ''
              }`}
              onClick={() => setActiveFilter(filter)}
            >
              {filter}
            </button>
          ))}

        </div>

      </div>

      {/* NOTIFICATION LIST */}
      <div className="notification-list">

        {filteredNotifications.length > 0 ? (

          filteredNotifications.map((notification) => (

            <div
              className={`notification-card ${
                !notification.read ? 'notification-unread' : ''
              }`}
              key={notification.id}
            >

              <div
                className={`notification-type-icon ${notification.type}`}
              >
                {getNotificationIcon(notification.type)}
              </div>

              <div className="notification-content">

                <div className="notification-card-heading">

                  <div>
                    <h3>{notification.title}</h3>

                    {!notification.read && (
                      <span className="unread-indicator">
                        New
                      </span>
                    )}
                  </div>

                  <span className="notification-date">
                    <CalendarDays size={14} />
                    {notification.date}
                  </span>

                </div>

                <p className="notification-message">
                  {notification.message}
                </p>

                <div className="notification-card-footer">

                  {(notification.issueId || notification.complaintId) && (
                    <span
                      className="notification-complaint-id"
                      style={onViewComplaint ? { cursor: 'pointer', textDecoration: 'underline' } : {}}
                      onClick={() => {
                        if (typeof onViewComplaint === 'function') {
                          handleMarkAsRead(notification.id);
                          onViewComplaint(notification.complaint_code || notification.issueId || notification.complaintId || notification.complaint_id);
                        }
                      }}
                    >
                      {notification.issueId || notification.complaintId}
                    </span>
                  )}

                  <span className="notification-time">
                    {notification.time}
                  </span>

                  <div className="notification-actions">

                    {!notification.read && (
                      <button
                        className="notification-action read-action"
                        onClick={() =>
                          handleMarkAsRead(notification.id)
                        }
                      >
                        <Check size={15} />
                        Mark as Read
                      </button>
                    )}

                    <button
                      className="notification-action delete-action"
                      onClick={() => handleDelete(notification.id)}
                    >
                      <Trash2 size={15} />
                      Dismiss
                    </button>

                  </div>

                </div>

              </div>

            </div>

          ))

        ) : loadingNotifications ? (

          <div className="notification-empty">

            <div className="notification-empty-icon">
              <Clock size={35} />
            </div>

            <h3>Loading Notifications...</h3>

            <p>Fetching your latest notifications from Campus Resolve Ledger.</p>

          </div>

        ) : (

          <div className="notification-empty">

            <div className="notification-empty-icon">
              <ShieldCheck size={35} />
            </div>

            <h3>No Notifications Found</h3>

            <p>
              {activeFilter === 'Unread'
                ? 'You are all caught up! There are no unread notifications.'
                : activeFilter === 'Read'
                  ? 'You do not have any read notifications.'
                  : 'You do not have any notifications yet.'}
            </p>

          </div>

        )}

      </div>

    </div>
  );
}

export default FacultyNotifications;