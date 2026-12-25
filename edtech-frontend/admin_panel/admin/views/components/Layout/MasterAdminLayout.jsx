import React from 'react';
import { Outlet, Navigate } from 'react-router-dom';
import Sidebar from '../Sidebar/Sidebar';
import Topbar from '../Topbar/Topbar';
import { useAuth } from '../../../../../src/models/context/AuthContext';
import { adminPortalRedirect } from '../../../../../src/models/auth/portalAccess';
import styles from './MasterAdminLayout.module.css';

const MasterAdminLayout = () => {
  const { user, isAuthenticated, loading } = useAuth();
  const redirectTo = adminPortalRedirect({ isAuthenticated, role: user?.role });

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', background: 'var(--color-bg)' }}>
        <div style={{ fontSize: 'var(--text-lg)', color: 'var(--color-text-secondary)', fontWeight: '600' }}>Loading Admin Portal...</div>
      </div>
    );
  }

  // A signed-in student is sent to their own dashboard: the admin login form is
  // not something the account they hold could ever satisfy.
  if (redirectTo) {
    return <Navigate to={redirectTo} replace />;
  }

  return (
    <div className={styles.layoutContainer}>
      <Sidebar />
      <div className={styles.mainContent}>
        <Topbar />
        <main className={styles.pageContent}>
          <Outlet />
        </main>
      </div>
    </div>
  );
};

export default MasterAdminLayout;
