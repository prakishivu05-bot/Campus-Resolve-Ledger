import './Notifications.css';
import { useState } from 'react';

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

function Notifications() {
  const [activeFilter, setActiveFilter] = useState('All');

  const [notifications, setNotifications] = useState([
    {
      id: 1,
      type: 'success',
      title: 'Complaint Resolved',
      message:
        'Your complaint about Library Wi-Fi connectivity has been successfully resolved.',
      complaintId: 'CLR-0010',
      date: '10 Nov 2026',
      time: '10:30 AM',
      read: false,
    },
    {
      id: 2,
      type: 'assignment',
      title: 'Faculty Assigned',
      message:
        'Your classroom projector complaint has been assigned to the Infrastructure Department.',
      complaintId: 'CLR-0012',
      date: '09 Nov 2026',
      time: '02:15 PM',
      read: false,
    },
    {
      id: 3,
      type: 'progress',
      title: 'Complaint Status Updated',
      message:
        'Your complaint regarding the classroom projector is now In Progress.',
      complaintId: 'CLR-0012',
      date: '09 Nov 2026',
      time: '11:00 AM',
      read: false,
    },
    {
      id: 4,
      type: 'reminder',
      title: 'Deadline Reminder',
      message:
        'The expected resolution deadline for your water cooler complaint is approaching.',
      complaintId: 'CLR-0011',
      date: '08 Nov 2026',
      time: '09:00 AM',
      read: true,
    },
    {
      id: 5,
      type: 'submission',
      title: 'Complaint Submitted Successfully',
      message:
        'Your complaint about the broken classroom furniture has been registered successfully.',
      complaintId: 'CLR-0009',
      date: '30 Oct 2026',
      time: '12:45 PM',
      read: true,
    },
    {
      id: 6,
      type: 'warning',
      title: 'Additional Information Required',
      message:
        'Please provide additional details regarding your hostel maintenance complaint.',
      complaintId: 'CLR-0008',
      date: '28 Oct 2026',
      time: '03:20 PM',
      read: true,
    },
    {
      id: 7,
      type: 'success',
      title: 'Complaint Closed',
      message:
        'Your classroom lighting complaint has been marked as closed.',
      complaintId: 'CLR-0006',
      date: '25 Oct 2026',
      time: '04:10 PM',
      read: true,
    },
  ]);

  // Filter notifications
  const filteredNotifications = notifications.filter((notification) => {
    if (activeFilter === 'Unread') {
      return !notification.read;
    }

    if (activeFilter === 'Read') {
      return notification.read;
    }

    return true;
  });

  // Count notifications
  const totalCount = notifications.length;

  const unreadCount = notifications.filter(
    (notification) => !notification.read
  ).length;

  const readCount = notifications.filter(
    (notification) => notification.read
  ).length;

  // Mark individual notification as read
  const handleMarkAsRead = (id) => {
    setNotifications((previous) =>
      previous.map((notification) =>
        notification.id === id
          ? { ...notification, read: true }
          : notification
      )
    );
  };

  // Mark all notifications as read
  const handleMarkAllAsRead = () => {
    setNotifications((previous) =>
      previous.map((notification) => ({
        ...notification,
        read: true,
      }))
    );
  };

  // Delete individual notification
  const handleDelete = (id) => {
    setNotifications((previous) =>
      previous.filter((notification) => notification.id !== id)
    );
  };

  // Notification icon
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
            Stay updated with the latest activity on your campus complaints.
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

                  <span className="notification-complaint-id">
                    {notification.complaintId}
                  </span>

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
                      Delete
                    </button>

                  </div>

                </div>

              </div>

            </div>

          ))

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

export default Notifications;