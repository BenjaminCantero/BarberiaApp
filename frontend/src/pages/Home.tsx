import { Link } from 'react-router-dom';
import { useState } from 'react';
import { AppNavbar } from '../components/AppNavbar';
import { BrandMark } from '../components/BrandMark';
import { DashboardIcon } from '../components/DashboardLayout';
import { PortfolioGallery, type GalleryItem } from '../components/PortfolioGallery';
import { useBarbers } from '../hooks/useBarbers';
import { usePublicPortfolio } from '../hooks/usePortfolio';
import { formatPrice } from '../lib/format';
import { brand } from '../config/brand';

export function Home() {
  const { data: barbers, isLoading, isError, refetch } = useBarbers();
  const { data: photos } = usePublicPortfolio(12);
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const services = [...new Map(barbers?.flatMap((barber) => barber.services.map(({ service }) => [service.id, { ...service, barberId: barber.id }] as const))).values()];
  const selectedService = services.find((service) => service.id === selectedServiceId) ?? services[0];
  const gallery: GalleryItem[] = (photos ?? []).map((photo) => ({
    id: photo.id, src: photo.imageUrl,
    alt: photo.caption ? `Trabajo: ${photo.caption}` : `Trabajo de ${photo.barber?.user.name ?? brand.name}`,
    caption: photo.caption,
    barber: photo.barber ? { id: photo.barber.id, name: photo.barber.user.name } : undefined,
  }));

  return <div className="app-shell turno-home">
    <AppNavbar />
    <main>
      <section className="turno-hero">
        <div className="turno-hero-copy"><h1>Tu próximo<br />buen corte.</h1><p>Un corte, un cambio, tu momento. Elige qué te hacemos y encuentra tu próximo turno.</p>{services.length > 0 && <fieldset className="hero-service-picker"><legend>¿Qué te hacemos?</legend>{services.map((service) => <label key={service.id}><input type="radio" name="hero-service" value={service.id} checked={selectedService?.id === service.id} onChange={() => setSelectedServiceId(service.id)} /><span><strong>{service.name}</strong><small>{service.durationMin} minutos</small></span><b>{formatPrice(service.price)}</b></label>)}</fieldset>}<div className="turno-hero-actions"><Link to={selectedService ? `/barbers/${selectedService.barberId}?serviceId=${encodeURIComponent(selectedService.id)}` : '/barbers'} className="btn-primary">Ver horarios<DashboardIcon name="arrow" /></Link><Link to="/barbers" className="btn-secondary">Conocer al equipo</Link></div><p className="turno-hero-note"><DashboardIcon name="check" />Reserva sin crear cuenta. Confirmación por correo.</p></div>
        <figure className="turno-hero-media"><img src="/brand/turno-tools.webp" alt="Composición editorial de tijeras, máquina de corte y peine sobre una superficie azul clara" width="1536" height="1024" fetchPriority="high" /><figcaption><BrandMark /><span>El oficio está en los detalles.</span></figcaption></figure>
      </section>

      <div className="turno-public-wrap">
        <section id="servicios" className="turno-home-section turno-services">
          <div className="turno-section-intro"><h2>Encuentra tu próximo corte.</h2><p>Revisa el servicio y su precio. Después eliges quién te atiende y cuándo.</p><Link to="/barbers" className="turno-text-link">Conocer al equipo<DashboardIcon name="arrow" /></Link></div>
          <div>
            {isLoading && <div className="turno-public-empty" role="status">Cargando los servicios disponibles…</div>}
            {isError && <div className="turno-public-empty" role="alert"><h3>No pudimos cargar los servicios</h3><p>Revisa tu conexión y vuelve a intentarlo.</p><button type="button" className="btn-secondary" onClick={() => { void refetch(); }}>Reintentar</button></div>}
            {!isLoading && !isError && services.length === 0 && <div className="turno-public-empty"><h3>Estamos preparando la agenda</h3><p>Los servicios aparecerán aquí cuando estén disponibles para reservar.</p></div>}
            <div className="turno-service-list">{services.map((service) => <Link key={service.id} to={`/barbers/${service.barberId}?serviceId=${encodeURIComponent(service.id)}`}><div><h3>{service.name}</h3><p>{service.durationMin} minutos{service.description ? ` · ${service.description}` : ''}</p></div><strong>{formatPrice(service.price)}</strong><DashboardIcon name="arrow" /></Link>)}</div>
          </div>
        </section>

        {!!barbers?.length && <section className="turno-home-section"><div className="turno-section-heading"><div><h2>Elige con quién va tu estilo.</h2><p>Conoce al equipo y encuentra a tu barbero.</p></div><Link to="/barbers" className="btn-secondary">Ver todo el equipo<DashboardIcon name="arrow" /></Link></div><div className="turno-team">{barbers.map((barber) => <Link to={`/barbers/${barber.id}`} key={barber.id}><div className="turno-team-person">{barber.user.avatarUrl ? <img src={barber.user.avatarUrl} width="64" height="64" alt="" /> : <span className="turno-team-initials" aria-hidden="true">{barber.user.name.split(' ').map((word) => word[0]).slice(0, 2).join('')}</span>}<div><h3>{barber.user.name}</h3><span>{barber.services.length} servicios disponibles</span></div></div><p>{barber.bio || 'Consulta sus servicios y encuentra el horario para tu próxima visita.'}</p><span className="turno-text-link">Ver perfil y reservar<DashboardIcon name="arrow" /></span></Link>)}</div></section>}

        <section id="trabajos" className="turno-home-section"><div className="turno-section-heading"><div><h2>El trabajo habla.</h2><p>Encuentra un trabajo que te guste y reserva con quien lo hizo.</p></div>{brand.contact.instagramUrl && <a className="turno-text-link" href={brand.contact.instagramUrl} target="_blank" rel="noreferrer">Ver Instagram<DashboardIcon name="arrow" /></a>}</div>{gallery.length ? <PortfolioGallery items={gallery} showBarber bookingLinks max={12} /> : <div className="turno-gallery-empty"><DashboardIcon name="scissors" /><div><h3>Pronto, nuevos trabajos por aquí.</h3><p>Mientras tanto, conoce a los barberos y explora sus servicios.</p></div><Link to="/barbers" className="btn-secondary">Conocer al equipo<DashboardIcon name="arrow" /></Link></div>}</section>

        {(brand.contact.address || brand.contact.phone || brand.contact.whatsappUrl) && <section className="turno-home-section turno-contact"><h2>Nos vemos en el estudio.</h2><div>{brand.contact.address && <p>{brand.contact.address}</p>}{brand.contact.phone && <a href={`tel:${brand.contact.phone}`}>{brand.contact.phone}</a>}{brand.contact.whatsappUrl && <a href={brand.contact.whatsappUrl} target="_blank" rel="noreferrer">Escríbenos por WhatsApp</a>}{brand.contact.mapsUrl && <a href={brand.contact.mapsUrl} target="_blank" rel="noreferrer">Cómo llegar</a>}</div></section>}
      </div>

      <section className="turno-closing"><div><h2>Haz espacio<br />para tu próximo corte.</h2><p>Servicio, barbero y horario. Tu próxima visita empieza aquí.</p></div><Link className="btn-primary" to="/barbers">Encontrar mi turno<DashboardIcon name="arrow" /></Link></section>
    </main>
    <footer className="turno-public-footer"><Link to="/" aria-label={`${brand.name}, inicio`}><BrandMark /></Link><nav aria-label="Pie de página"><Link to="/barbers">Barberos</Link><Link to="/login">Iniciar sesión</Link>{brand.contact.instagramUrl && <a href={brand.contact.instagramUrl} target="_blank" rel="noreferrer">Instagram</a>}</nav><span>{brand.descriptor}</span></footer>
  </div>;
}
