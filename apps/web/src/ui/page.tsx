import { ChevronLeft } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';

interface PageProps {
  readonly title: string;
  /** Where "Back" leads when this page was opened directly. Without it, this is a main page. */
  readonly back?: string;
  readonly action?: ReactNode;
  /** The large title at the top. A page with its own start, such as an amount, leaves it out. */
  readonly head?: boolean;
  readonly children: ReactNode;
}

/** A page with a large title that moves into the bar when the page scrolls. */
export function Page({ title, back, action, head = true, children }: PageProps) {
  const [scrolled, setScrolled] = useState(false);
  const mark = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { key } = useLocation();

  useEffect(() => {
    document.title = `${title} · Splitify`;
  }, [title]);
  useEffect(() => {
    if (!mark.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => setScrolled(entry?.isIntersecting === false),
      { rootMargin: '-60px 0px 0px' },
    );
    observer.observe(mark.current);
    return () => observer.disconnect();
  }, []);

  const goBack = () =>
    // A page that was opened directly has no history of this app behind it.
    key === 'default'
      ? navigate(back ?? '/', { replace: true, viewTransition: true })
      : navigate(-1);

  return (
    <>
      <header className="bar" data-scrolled={scrolled}>
        {back === undefined ? (
          <span />
        ) : (
          <button type="button" className="round" aria-label="Back" onClick={() => void goBack()}>
            <ChevronLeft size={22} aria-hidden style={{ marginLeft: -2 }} />
          </button>
        )}
        <p className={`bar-title ellipsis ${head ? '' : 'always'}`} aria-hidden={head}>
          {title}
        </p>
        {action ?? <span />}
      </header>
      {head ? (
        <div className="page-head" ref={mark}>
          <h1 className="title grow">{title}</h1>
        </div>
      ) : (
        <div ref={mark}>
          <h1 className="visually-hidden">{title}</h1>
        </div>
      )}
      {children}
    </>
  );
}
