import { META_TITLE } from '@/app/config';
import type { ReactNode, Ref } from 'react';
import IconFull from '@/components/icons/IconFull';
import styles from './auth-panel.module.css';

export function AuthPanelHeading({ id, title, description, action, ref }: {
  id: string;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  ref?: Ref<HTMLHeadingElement>;
}) {
  return <div className={styles.intro}>
    <h1 id={id} ref={ref} tabIndex={ref ? -1 : undefined}>{title}</h1>
    {description && <p>{description}</p>}
    {action && <p>{action}</p>}
  </div>;
}

export default function AuthPanelLayout({ labelledBy, children }: {
  labelledBy: string;
  children: ReactNode;
}) {
  return <div className={styles.page}>
    <div className={styles.frame}>
      <div className={styles.photo} aria-hidden="true" />
      <section className={styles.panel} aria-labelledby={labelledBy}>
        <header className={styles.brand}>
          <span className={styles.mark}><IconFull includeTitle={false} width={29} /></span>
          <span>{META_TITLE}</span>
        </header>
        {children}
      </section>
    </div>
  </div>;
}
