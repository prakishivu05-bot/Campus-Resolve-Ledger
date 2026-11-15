import { useContext } from 'react';
import { ComplaintContext } from './complaintContext.js';

export function useComplaints() {
  const context = useContext(ComplaintContext);

  if (!context) {
    throw new Error('useComplaints must be used inside ComplaintProvider.');
  }

  return context;
}
