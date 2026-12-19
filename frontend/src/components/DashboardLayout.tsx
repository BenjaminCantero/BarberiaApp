import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { brand } from '../config/brand';
import { useAuthStore } from '../store/auth.store';
import { useLogout } from '../hooks/useAuth';
import { ThemeToggle } from './ThemeToggle';
import '../styles/dashboard.css';

export type DashboardIconName = 'overview' | 'calendar' | 'team' | 'services' | 'gallery' | 'plus' | 'profile' | 'clock' | 'certificate' | 'arrow' | 'logout' | 'scissors' | 'check';

export function DashboardIcon({ name, className = '' }: { name: DashboardIconName; className?: string }) {
  const paths: Record<DashboardIconName, ReactNode> = {
    overview: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4M8 14h2M14 14h2M8 18h2" /></>,
    team: <><circle cx="9" cy="8" r="3.5" /><path d="M2 21v-2a7 7 0 0 1 14 0v2M16 4a3.5 3.5 0 0 1 0 7M19 15a5 5 0 0 1 3 5v1" /></>,
    services: <><path d="M4 7h16M4 12h16M4 17h16M8 4v6M16 9v6M10 14v6" /></>,
    gallery: <><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="8" cy="8" r="1.5" /><path d="m21 15-5-5L5 21" /></>,
    plus: <path d="M12 5v14M5 12h14" />,
    profile: <><circle cx="12" cy="8" r="4" /><path d="M4 21v-2a8 8 0 0 1 16 0v2" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    certificate: <><rect x="4" y="3" width="16" height="14" rx="2" /><path d="m9 17-1 5 4-2 4 2-1-5M8 7h8M8 11h5" /></>,
    arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
    logout: <><path d="M9 4H4v16h5M10 12h11m-4-4 4 4-4 4" /></>,
    scissors: <><circle cx="6" cy="18" r="3" /><circle cx="18" cy="18" r="3" /><path d="m8 16 12-13M16 16 4 3M12 11l2 2" /></>,
    check: <path d="m5 12 4 4L19 6" />,
  };
  return <svg className={`workspace-icon ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

export interface DashboardNavItem {
  id: string;
  label: string;
  icon: DashboardIconName;
  href?: string;
  badge?: number;
}

export function DashboardLayout({ children, items, activeId, onNavigate, role, dashboardPath }: {
  children: ReactNode;
  items: DashboardNavItem[];
  activeId: string;
  onNavigate?: (id: string) => void;
  role: string;
  dashboardPath: string;
}) {
  const { user } = useAuthStore();
  const logout = useLogout();
  useEffect(() => {
    const previousTitle = document.title;
    const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    const previousIcon = favicon?.getAttribute('href');
    const previousType = favicon?.getAttribute('type');
    document.title = `${role} · ${brand.name}`;
    favicon?.setAttribute('href', '/brand/turno-mark.svg');
    favicon?.setAttribute('type', 'image/svg+xml');
    return () => {
      document.title = previousTitle;
      if (previousIcon) favicon?.setAttribute('href', previousIcon);
      if (previousType) favicon?.setAttribute('type', previousType);
    };
  }, [role]);
  const initials = (user?.name ?? '').split(' ').filter(Boolean).slice(0, 2).map((word) => word[0]).join('');
  const navigation = (mobile: boolean) => <nav className={mobile ? 'workspace-mobile-nav' : 'workspace-navigation'} aria-label={`Navegación ${role}${mobile ? ' móvil' : ''}`}>
    {items.map((item) => {
      const content = <><DashboardIcon name={item.icon} /><span>{item.label}</span>{!!item.badge && <b className="workspace-nav-count">{item.badge}</b>}</>;
      return item.href
        ? <Link key={item.id} to={item.href} className={item.id === activeId ? 'is-active' : ''} aria-current={item.id === activeId ? 'page' : undefined}>{content}</Link>
        : <button key={item.id} type="button" className={item.id === activeId ? 'is-active' : ''} aria-current={item.id === activeId ? 'page' : undefined} onClick={() => onNavigate?.(item.id)}>{content}</button>;
    })}
  </nav>;

  return <div className="workspace-shell">
    <a className="workspace-skip" href="#workspace-content">Ir al contenido</a>
    <header className="workspace-topbar">
      <Link to={dashboardPath} className="workspace-wordmark" aria-label={`${brand.name}, mi panel`}>{brand.wordmark}<span>.</span><small>{brand.descriptor}</small></Link>
      <div className="workspace-top-actions">
        <Link className="workspace-site-link" to="/barbers">Ver barberos<DashboardIcon name="arrow" /></Link>
        <ThemeToggle />
        <Link to="/profile" className="workspace-account" aria-label={`Mi perfil, ${user?.name ?? role}`}><span className="workspace-avatar" aria-hidden="true">{initials || <DashboardIcon name="profile" />}</span><span><strong>{user?.name?.split(' ')[0] ?? 'Mi cuenta'}</strong><small>{role}</small></span></Link>
        <button type="button" className="workspace-signout" aria-label="Cerrar sesión" title="Cerrar sesión" disabled={logout.isPending} onClick={() => logout.mutate()}><DashboardIcon name="logout" /></button>
      </div>
    </header>
    <div className="workspace-frame">
      <aside className="workspace-rail">
        <p className="workspace-rail-title">{role === 'Cliente' ? 'Tu espacio' : role === 'Barbero' ? 'Mi estudio' : 'Administración'}</p>
        {navigation(false)}
        <div className="workspace-rail-bottom"><Link to="/profile"><DashboardIcon name="profile" />Mi cuenta</Link><div className="workspace-rail-note"><DashboardIcon name="scissors" /><p>Haz tiempo<br /><strong>para un buen corte.</strong></p></div><span>{brand.name} · {brand.descriptor}</span></div>
      </aside>
      <div className="workspace-body">{navigation(true)}<main id="workspace-content" className="workspace-main" tabIndex={-1}>{children}</main><footer className="workspace-footer"><span>{brand.name} · {brand.descriptor}</span><span>Tu próximo turno empieza aquí.</span></footer></div>
    </div>
  </div>;
}

export function DashboardHeader({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return <header className="workspace-heading"><div><h1>{title}</h1><p>{description}</p></div>{action}</header>;
}

export function DashboardLoading() {
  return <div className="workspace-loading" role="status" aria-label="Cargando datos"><div /><div /><div /><span className="sr-only">Cargando datos…</span></div>;
}

export function DashboardError({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="workspace-error" role="alert"><div><strong>No pudimos cargar esta información</strong><p>{message}</p></div>{retry && <button type="button" className="btn-secondary" onClick={retry}>Reintentar</button>}</div>;
}
