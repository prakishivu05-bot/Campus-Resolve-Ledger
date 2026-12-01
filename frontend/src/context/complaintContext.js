import { createContext } from 'react';

export const ComplaintContext = createContext(null);

export { useComplaints } from './useComplaints.js';

export const initialComplaints = [
    {
      id: 'CLR-0046',
      title: 'Computer Lab Systems Not Working',
      student: 'Rahul Sharma',
      usn: '1RN23CS045',
      department: 'CSE',
      category: 'IT Infrastructure',
      priority: 'High',
      date: '13 Nov 2026',
      location: 'Computer Lab 2',
      description:
        'Several computers in Computer Lab 2 are not starting properly. Students are unable to complete their practical assignments. The issue has been occurring for the past three days.',
      attachment: 'computer_lab_issue.jpg',
      status: 'Pending Verification',
    },
    {
      id: 'CLR-0047',
      title: 'Classroom Projector Not Working',
      student: 'Priya Kumar',
      usn: '1RN23EC032',
      department: 'ECE',
      category: 'Classroom Facilities',
      priority: 'Medium',
      date: '12 Nov 2026',
      location: 'ECE Classroom 204',
      description:
        'The projector in classroom 204 is not displaying any output. Faculty members are facing difficulties conducting presentations and lectures.',
      attachment: 'projector_problem.pdf',
      status: 'Pending Verification',
    },
    {
      id: 'CLR-0048',
      title: 'Water Leakage in Laboratory',
      student: 'Arjun Rao',
      usn: '1RN23IS018',
      department: 'ISE',
      category: 'Infrastructure',
      priority: 'High',
      date: '12 Nov 2026',
      location: 'ISE Laboratory',
      description:
        'Water is leaking from the ceiling of the laboratory. This may damage electrical equipment and create safety concerns for students.',
      attachment: 'water_leakage.jpg',
      status: 'Pending Verification',
    },
    {
      id: 'CLR-0049',
      title: 'Classroom Fan Not Working',
      student: 'Sneha Patel',
      usn: '1RN23EE027',
      department: 'EEE',
      category: 'Electrical Maintenance',
      priority: 'Low',
      date: '11 Nov 2026',
      location: 'EEE Classroom 105',
      description:
        'One of the ceiling fans in the classroom is not functioning. Students are experiencing discomfort during lectures.',
      attachment: 'fan_issue.jpg',
      status: 'Pending Verification',
    },
    {
      id: 'CLR-0050',
      title: 'Laboratory Equipment Issue',
      student: 'Kiran Kumar',
      usn: '1RN23ME015',
      department: 'ME',
      category: 'Laboratory Equipment',
      priority: 'Medium',
      date: '10 Nov 2026',
      location: 'Mechanical Workshop',
      description:
        'A laboratory machine is not operating correctly. Students are unable to perform the scheduled practical experiments.',
      attachment: 'equipment_issue.pdf',
      status: 'Pending Verification',
    },
  ];
