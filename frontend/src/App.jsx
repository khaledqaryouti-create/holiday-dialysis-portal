import { Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth, roleHelpers } from './auth.jsx';
import { Icon } from './components/Icon.jsx';
import { Loading, initials } from './components/ui.jsx';
import { ROLE_LABELS } from '@domain/constants.js';
import LoginPage from './pages/LoginPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import WizardPage from './pages/WizardPage.jsx';
import RequestDetailPage from './pages/RequestDetailPage.jsx';
import ReportsPage from './pages/ReportsPage.jsx';
import AdminPage from './pages/AdminPage.jsx';
import PatientsPage from './pages/PatientsPage.jsx';
import NotificationsPage from './pages/NotificationsPage.jsx';
import HelpPage from './pages/HelpPage.jsx';
import ChangePasswordPage from './pages/ChangePasswordPage.jsx';
import { ResetPasswordPage } from './components/PasswordReset.jsx';
import { useBranding } from './branding.jsx';
import { BrandBlock, ContactMenu } from './components/Brand.jsx';
import ClinicSwitcher from './components/ClinicSwitcher.jsx';
import { t } from './terms.jsx';

export default function App() {
  const { loading, user, options } = useAuth();
  if (loading) return <Loading />;
  if (window.location.pathname === '/reset-password') return <ResetPasswordPage />; // link from the reset email
  if (!user) return <LoginPage />;
  if (user.mustChangePassword) return <ChangePasswordPage forced />;
  const h = roleHelpers(user);
  const home = h.usesRequests ? '/' : '/admin';
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={h.usesRequests ? <DashboardPage /> : <Navigate to="/admin" replace />} />
        <Route path="requests/new" element={h.isClinicStaff || h.isProvider ? <WizardPage /> : <Navigate to={home} replace />} />
        <Route path="requests/:id/edit" element={<WizardPage />} />
        <Route path="requests/:id" element={<RequestDetailPage />} />
        <Route path="patients" element={h.isClinicStaff || h.isAdmin ? <PatientsPage /> : <Navigate to={home} replace />} />
        <Route path="reports" element={h.usesRequests && !h.isProvider ? <ReportsPage /> : <Navigate to={home} replace />} />
        <Route path="admin/*" element={h.isAdmin ? <AdminPage /> : <Navigate to={home} replace />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="help" element={<HelpPage />} />
        <Route path="account/password" element={user.hasLocalPassword && options?.local ? <ChangePasswordPage /> : <Navigate to={home} replace />} />
        <Route path="*" element={<Navigate to={home} replace />} />
      </Route>
    </Routes>
  );
}

function mainNav(h, onRequests) {
  const nav = [];
  if (h.usesRequests) {
    nav.push({ to: '/', label: h.isClinicStaff ? t('nav.myRequests') : t('nav.workQueue'), icon: 'list', on: onRequests });
    if (!h.isProvider) nav.push({ to: '/reports', label: t('nav.reports'), icon: 'chart' });
  } else if (h.isAdmin) nav.push({ to: '/patients', label: t('nav.patients'), icon: 'users' });
  if (h.isAdmin) nav.push({ to: '/admin', label: t('nav.adminSettings'), icon: 'gear' });
  nav.push({ to: '/help', label: t('nav.help'), icon: 'help' });
  return nav;
}

function headerClass(brand) {
  return brand.enabled && (brand.logoUrl || brand.companyName) ? 'branded' : '';
}

function homeLabel(brand) {
  const company = brand.enabled && brand.companyName ? `${brand.companyName} — ` : '';
  return `${company}${brand.portalTitle}, home`;
}

function navClass(isActive, on) {
  return `nav-btn ${isActive || on ? 'on' : ''}`;
}

function UserChip({ user, options, mode, logout }) {
  const roleText = user.roles.map((r) => ROLE_LABELS[r]).join(', ');
  const clinicText = user.clinics.map((c) => c.name).join(', ');
  const signedInClinic = user.clinics.length === 1 ? user.clinics[0].name : null;
  const titleClinics = clinicText ? ` · ${clinicText}` : '';
  const lineClinics = clinicText && !signedInClinic ? ` · ${clinicText}` : '';
  return (
    <>
      <div className="who">
        <span className="av" title={`${user.name} — ${roleText}${titleClinics}`}>{initials(user.name)}</span>
        <span className="who-t"><b>{user.name}</b><small>{roleText}{lineClinics}</small></span>
      </div>
      {user.hasLocalPassword && options?.local && <NavLink to="/account/password" className="btn sm on-dark ghost top-password" style={{ textDecoration: 'none' }}>Password</NavLink>}
      <button className="btn sm on-dark ghost" onClick={logout}>{mode === 'dev' ? 'Switch user' : 'Sign out'}</button>
    </>
  );
}

function Layout() {
  const { user, unread, logout, mode, options } = useAuth();
  const brand = useBranding();
  const h = roleHelpers(user);
  const loc = useLocation();
  const onRequests = loc.pathname === '/' || loc.pathname.startsWith('/requests') || loc.pathname.startsWith('/patients');
  const nav = mainNav(h, onRequests);
  const home = h.usesRequests ? '/' : '/admin';
  return (
    <>
      <header className={`top ${headerClass(brand)}`}>
        <div className="wrap top-in">
          <NavLink to={home} className="brand" style={{ textDecoration: 'none' }} aria-label={homeLabel(brand)}>
            <BrandBlock b={brand} />
          </NavLink>
          <nav className="nav" aria-label="Main">
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.to === '/'} style={{ textDecoration: 'none' }} title={n.label}
                className={({ isActive }) => navClass(isActive, n.on)}>
                <Icon name={n.icon} /><span>{n.label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="top-right">
            <ClinicSwitcher />
            <ContactMenu b={brand} />
            <NavLink to="/notifications" className="icon-btn" aria-label={`Notifications, ${unread} unread`}>
              <Icon name="bell" size={20} />{unread > 0 && <span className="dot">{unread}</span>}
            </NavLink>
            <UserChip user={user} options={options} mode={mode} logout={logout} />
          </div>
        </div>
      </header>
      {mode === 'dev' && <div className="proto-bar">Development sign-in is on. Set AUTH_MODE=standard before go-live, after setting up Admin Settings → Sign-in & Directory.</div>}
      <main className="wrap"><Outlet /></main>
      <nav className="bottom-nav" aria-label="Main">
        {nav.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => `bottom-nav-btn ${isActive || n.on ? 'on' : ''}`}>
            <Icon name={n.icon} /><span>{n.label}</span>
          </NavLink>
        ))}
      </nav>
    </>
  );
}
