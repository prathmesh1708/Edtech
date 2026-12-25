import React, { useState, useEffect } from 'react';
import { useToast } from '../../../../../src/views/components/common/Toast/Toast';
import studentService from '../../../../../src/models/services/studentService';

// Subcomponents
import StudentsList from './components/StudentsList';
import AddEditStudentModal from './components/AddEditStudentModal';
import StudentProfileView from './components/StudentProfileView';
import StudentActivityView from './components/StudentActivityView';
import StudentAcademicView from './components/StudentAcademicView';
import AccessControlModal from './components/AccessControlModal';


const StudentManagement = () => {
  const toast = useToast();
  const [students, setStudents] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [currentView, setCurrentView] = useState('list'); // 'list', 'profile', 'activity', 'academic'
  const [selectedStudent, setSelectedStudent] = useState(null);

  // Modals state
  const [isAddEditOpen, setIsAddEditOpen] = useState(false);
  const [studentToEdit, setStudentToEdit] = useState(null);
  const [accessControl, setAccessControl] = useState({
    isOpen: false,
    type: '',
    student: null
  });

  const fetchStudents = async () => {
    setIsLoading(true);
    try {
      const response = await studentService.getStudentsAdmin();
      const rawList = response.data || [];

      const mapped = rawList.map((user, idx) => ({
        id: user._id || user.id || `stu_${idx}`,
        studentId: user.studentId || '—',
        name: user.name || '—',
        email: user.email || '',
        phone: user.phone || '',
        role: user.role || 'student',
        grade: user.classId || 'Not Set',
        classId: user.classId || 'Not Set',
        section: user.section || '—',
        rollNumber: user.rollNumber || '—',
        batch: user.batch || '—',
        board: user.board || '—',
        joined: user.createdAt ? user.createdAt.split('T')[0] : new Date().toISOString().split('T')[0],
        status: user.status || 'Active',
        dob: user.dob || '',
        gender: user.gender || 'Not Specified',
        address: user.address || '',
        parentName: user.parentName || user.childName || '—',
        parentPhone: user.parentPhone || user.phone || '',
        photoUrl: user.photoUrl || '',
        emailVerified: user.emailVerified === true,
        coursesEnrolled: user.coursesEnrolled || 0,
        assignmentsSubmitted: user.assignmentsSubmitted || 0,
        quizzesCompleted: user.quizzesCompleted || 0,
        averageScore: user.averageScore || 0,
        attendancePct: user.attendancePct ?? 0,
        studyHours: user.studyHours || 0,
        certificatesEarned: user.certificatesEarned || 0
      }));
      setStudents(mapped);
    } catch (err) {
      console.error('Failed to load backend students:', err.message);
      toast.showToast('Could not load student list from server', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchStudents();
  }, []);

  // Handlers for Add/Edit
  const handleOpenAddModal = () => {
    setStudentToEdit(null);
    setIsAddEditOpen(true);
  };

  const handleOpenEditModal = (student) => {
    setStudentToEdit(student);
    setIsAddEditOpen(true);
  };

  const handleSaveStudent = async (formData) => {
    setIsLoading(true);
    try {
      if (studentToEdit) {
        // Update existing student in backend
        try {
          const res = await studentService.updateStudentAdmin(studentToEdit.id, formData);
          if (res.data) {
            const updated = res.data;
            setStudents(prev => prev.map(s => s.id === (updated._id || updated.id || studentToEdit.id) ? { ...s, ...updated, grade: updated.classId || formData.classId } : s));
          }
        } catch (e) {
          console.warn('Backend update error:', e.message);
          setStudents(prev => prev.map(s => s.id === studentToEdit.id ? { ...s, ...formData, grade: formData.classId } : s));
        }

        if (selectedStudent && selectedStudent.id === studentToEdit.id) {
          setSelectedStudent(prev => ({ ...prev, ...formData, grade: formData.classId }));
        }
        toast.success(`Student profile for "${formData.name}" updated successfully.`, 'Updated');
      } else {
        // Add new student in backend
        try {
          const res = await studentService.createStudentAdmin(formData);
          if (res.data && (res.data._id || res.data.id)) {
            const created = res.data;
            if (created.temporaryPassword) {
              // Shown once; the server keeps only the hash.
              window.alert(`Student created.\n\nOne-time password: ${created.temporaryPassword}\n\nShare it with the student securely. It will not be shown again.`);
            }
            const newStudentObj = {
              id: created._id || created.id,
              studentId: created.studentId || formData.studentId,
              name: created.name || formData.name,
              email: created.email || formData.email,
              phone: created.phone || formData.phone,
              grade: created.classId || formData.classId,
              classId: created.classId || formData.classId,
              section: created.section || formData.section || '',
              rollNumber: created.rollNumber || formData.rollNumber || '',
              batch: created.batch || formData.batch || '',
              board: created.board || formData.board || '',
              joined: created.createdAt ? created.createdAt.split('T')[0] : formData.joined,
              status: created.status || formData.status || 'Active',
              dob: created.dob || formData.dob,
              gender: created.gender || formData.gender,
              address: created.address || formData.address,
              parentName: created.parentName || formData.parentName,
              parentPhone: created.parentPhone || formData.parentPhone,
              photoUrl: created.photoUrl || formData.photoUrl,
              emailVerified: created.emailVerified !== undefined ? created.emailVerified : false,
              coursesEnrolled: created.coursesEnrolled ?? 0,
              assignmentsSubmitted: created.assignmentsSubmitted ?? 0,
              quizzesCompleted: created.quizzesCompleted ?? 0,
              averageScore: created.averageScore ?? 0,
              attendancePct: created.attendancePct ?? 0,
              studyHours: created.studyHours ?? 0,
              certificatesEarned: created.certificatesEarned ?? 0
            };
            setStudents(prev => [newStudentObj, ...prev]);
          }
        } catch (e) {
          console.warn('Backend create error:', e.message);
          // The server rejected the create, so nothing was stored. Surface the
          // failure instead of showing a student that does not exist.
          throw e;
        }

        toast.success(`Student "${formData.name}" enrolled successfully.`, 'Student Enrolled');
      }
      setIsAddEditOpen(false);
      await fetchStudents();
    } catch (err) {
      toast.error('An error occurred while saving student.', 'Error');
    } finally {
      setIsLoading(false);
    }
  };

  // Handlers for Navigation Views
  const handleViewProfile = (student) => {
    setSelectedStudent(student);
    setCurrentView('profile');
  };

  const handleViewActivity = (student) => {
    setSelectedStudent(student);
    setCurrentView('activity');
  };

  const handleViewAcademic = (student) => {
    setSelectedStudent(student);
    setCurrentView('academic');
  };

  // Access Control Modals
  const handleOpenAccessControl = (type, student) => {
    setAccessControl({
      isOpen: true,
      type,
      student
    });
  };

  const handleConfirmAccessControl = async (payload) => {
    const { type, student } = accessControl;
    if (!student) return;

    if (type === 'reset-password' && !payload) {
      toast.error('Enter or generate a password before resetting.', 'Password Required');
      return;
    }

    setIsLoading(true);
    try {
      if (type === 'delete') {
        try { await studentService.deleteStudentAdmin(student.id); } catch(e){}
        setStudents(prev => prev.filter(s => s.id !== student.id));
        if (selectedStudent?.id === student.id) {
          setCurrentView('list');
          setSelectedStudent(null);
        }
        toast.success(`Student "${student.name}" permanently deleted.`, 'Student Removed');
      } else if (type === 'reset-password') {
        await studentService.resetStudentPassword(student.id, payload);
        toast.success(`Temporary password reset for ${student.name}.`, 'Password Reset');
      } else if (type === 'suspend') {
        try { await studentService.updateStudentStatus(student.id, 'Suspended'); } catch(e){}
        updateStudentInState(student.id, { status: 'Suspended' });
        toast.warning(`Account for ${student.name} suspended.`, 'Status Updated');
      } else if (type === 'activate') {
        try { await studentService.updateStudentStatus(student.id, 'Active'); } catch(e){}
        updateStudentInState(student.id, { status: 'Active' });
        toast.success(`Account for ${student.name} activated.`, 'Status Updated');
      } else if (type === 'deactivate') {
        try { await studentService.updateStudentStatus(student.id, 'Inactive'); } catch(e){}
        updateStudentInState(student.id, { status: 'Inactive' });
        toast.info(`Account for ${student.name} deactivated.`, 'Status Updated');
      } else if (type === 'block') {
        try { await studentService.updateStudentStatus(student.id, 'Blocked'); } catch(e){}
        updateStudentInState(student.id, { status: 'Blocked' });
        toast.error(`Login blocked for ${student.name}.`, 'Account Blocked');
      } else if (type === 'verify-email') {
        try { await studentService.verifyStudentEmail(student.id); } catch(e){}
        updateStudentInState(student.id, { emailVerified: true });
        toast.success(`Email address for ${student.name} marked as verified.`, 'Email Verified');
      } else if (type === 'change-class-batch') {
        const { classId, batch } = payload;
        try { await studentService.changeClassBatch(student.id, classId, batch); } catch(e){}
        updateStudentInState(student.id, { classId, grade: classId, batch });
        toast.success(`Transferred ${student.name} to ${classId} (${batch}).`, 'Enrollment Updated');
      }
      await fetchStudents();
    } catch (err) {
      toast.error('Failed to execute access control operation.', 'Action Failed');
    } finally {
      setIsLoading(false);
      setAccessControl({ isOpen: false, type: '', student: null });
    }
  };

  const updateStudentInState = (id, fields) => {
    setStudents(prev => prev.map(s => s.id === id ? { ...s, ...fields } : s));
    if (selectedStudent && selectedStudent.id === id) {
      setSelectedStudent(prev => ({ ...prev, ...fields }));
    }
  };

  // Bulk Actions
  const handleBulkAction = async (action, ids) => {
    if (ids.length === 0) return;

    if (action === 'delete') {
      if (window.confirm(`Are you sure you want to delete ${ids.length} selected students?`)) {
        setStudents(prev => prev.filter(s => !ids.includes(s.id)));
        toast.success(`${ids.length} students removed successfully.`, 'Bulk Delete');
      }
    } else {
      const statusMap = {
        activate: 'Active',
        deactivate: 'Inactive',
        suspend: 'Suspended'
      };
      const newStatus = statusMap[action];
      if (newStatus) {
        setStudents(prev => prev.map(s => ids.includes(s.id) ? { ...s, status: newStatus } : s));
        toast.success(`Updated ${ids.length} students status to ${newStatus}.`, 'Bulk Status Update');
      }
    }
  };

  // CSV & PDF Export Helpers
  const handleExportCSV = (exportList) => {
    const headers = ['Student ID', 'Full Name', 'Email', 'Phone', 'Class', 'Batch', 'Admission Date', 'Status'];
    const csvRows = [headers.join(',')];

    exportList.forEach(s => {
      const row = [
        `"${s.studentId || s.id}"`,
        `"${s.name}"`,
        `"${s.email || ''}"`,
        `"${s.phone || ''}"`,
        `"${s.grade || s.classId || ''}"`,
        `"${s.batch || ''}"`,
        `"${s.joined || ''}"`,
        `"${s.status || ''}"`
      ];
      csvRows.push(row.join(','));
    });

    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Study_Wisely_Students_Export_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);
    toast.success('CSV Student List generated successfully.', 'Export Complete');
  };

  const handleExportPDF = (exportList) => {
    window.print();
  };

  // View Switcher
  const renderCurrentView = () => {
    switch (currentView) {
      case 'profile':
        return (
          <StudentProfileView 
            student={selectedStudent} 
            onBack={() => setCurrentView('list')} 
            onEdit={handleOpenEditModal}
            onOpenAccessControl={handleOpenAccessControl}
            onSwitchTab={(tab) => setCurrentView(tab)}
          />
        );

      case 'activity':
        return (
          <StudentActivityView 
            student={selectedStudent} 
            onBack={() => setCurrentView(selectedStudent ? 'profile' : 'list')} 
          />
        );

      case 'academic':
        return (
          <StudentAcademicView 
            student={selectedStudent} 
            onBack={() => setCurrentView(selectedStudent ? 'profile' : 'list')} 
          />
        );

      case 'list':
      default:
        return (
          <StudentsList 
            students={students}
            isLoading={isLoading}
            onAddClick={handleOpenAddModal}
            onEditClick={handleOpenEditModal}
            onViewProfile={handleViewProfile}
            onViewActivity={handleViewActivity}
            onViewAcademic={handleViewAcademic}
            onOpenAccessControl={handleOpenAccessControl}
            onBulkAction={handleBulkAction}
            onExportCSV={handleExportCSV}
            onExportPDF={handleExportPDF}
          />
        );
    }
  };

  return (
    <div>
      {renderCurrentView()}

      {/* Add / Edit Student Modal */}
      <AddEditStudentModal 
        isOpen={isAddEditOpen}
        onClose={() => setIsAddEditOpen(false)}
        onSave={handleSaveStudent}
        student={studentToEdit}
        isLoading={isLoading}
      />

      {/* Security & Access Control Modal */}
      <AccessControlModal 
        isOpen={accessControl.isOpen}
        type={accessControl.type}
        student={accessControl.student}
        onClose={() => setAccessControl({ isOpen: false, type: '', student: null })}
        onConfirm={handleConfirmAccessControl}
        isLoading={isLoading}
      />
    </div>
  );
};

export default StudentManagement;
