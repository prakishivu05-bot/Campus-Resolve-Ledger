import { useEffect, useState } from 'react';

import {
  ComplaintContext,
  initialComplaints,
} from './complaintContext.js';

export function ComplaintProvider({ children }) {

  // Load existing complaints from localStorage
  const [complaints, setComplaints] = useState(() => {
    try {
      const savedComplaints = localStorage.getItem(
        'campusResolveComplaints'
      );

      return savedComplaints
        ? JSON.parse(savedComplaints)
        : initialComplaints;

    } catch {
      return initialComplaints;
    }
  });

  // Keep this tab's state synchronized when another role updates a complaint
  // in a different tab of the same browser.
  useEffect(() => {
    const handleStorageChange = (event) => {
      if (event.key !== 'campusResolveComplaints' || !event.newValue) return;

      try {
        const latestComplaints = JSON.parse(event.newValue);
        if (Array.isArray(latestComplaints)) {
          setComplaints(latestComplaints);
        }
      } catch (error) {
        console.error('Unable to sync complaint updates from another tab:', error);
      }
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  // Save complaints whenever the data changes.
  useEffect(() => {
    try {
      localStorage.setItem(
        'campusResolveComplaints',
        JSON.stringify(complaints)
      );
    } catch (error) {
      console.error('Unable to save complaints:', error);
    }
  }, [complaints]);

  // Generate a unique complaint ID
  const generateComplaintId = () => {

    const highestId = complaints.reduce((max, complaint) => {

      const number = Number(
        complaint.id.replace('CLR-', '')
      );

      return Number.isNaN(number)
        ? max
        : Math.max(max, number);

    }, 0);

    return `CLR-${String(highestId + 1).padStart(4, '0')}`;
  };

  // Add a new complaint
  const addComplaint = (complaintData) => {

    const newComplaint = {
      ...complaintData,

      id: generateComplaintId(),

      status: 'Pending Verification',

      verificationRoute: null,

      createdAt: new Date().toISOString(),

      history: [
        {
          action: 'Complaint Submitted',
          performedBy: 'Student',
          date: new Date().toISOString(),
        },
      ],
    };

    setComplaints((previous) => [
      newComplaint,
      ...previous,
    ]);

    return newComplaint;
  };

  // Update an existing complaint
  const updateComplaint = (complaintId, updates) => {

    setComplaints((previous) =>
      previous.map((complaint) =>
        complaint.id === complaintId
          ? {
              ...complaint,
              ...updates,
            }
          : complaint
      )
    );
  };

  return (
    <ComplaintContext.Provider
      value={{
        complaints,
        setComplaints,
        addComplaint,
        updateComplaint,
      }}
    >
      {children}
    </ComplaintContext.Provider>
  );
}