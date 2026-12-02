import ReactMarkdown from 'react-markdown';
import { formatINR } from '@/lib/money';
import styles from './product.module.css';

type Props = {
  description: string | null;
  fabric: string | null;
  fit: string | null;
  careInstructions: string | null;
  shipping: { flatFee: number; freeAbove: number | null; daysMin: number; daysMax: number };
};

/**
 * Description, fabric & fit, care and shipping & returns. Native <details>, so they work without
 * JavaScript. react-markdown never renders raw HTML, so descriptions can't inject scripts.
 */
export function Accordions({ description, fabric, fit, careInstructions, shipping }: Props) {
  const lo = Math.min(shipping.daysMin, shipping.daysMax);
  const hi = Math.max(shipping.daysMin, shipping.daysMax);
  return (
    <div className={styles.accordions}>
      {description && (
        <details className={styles.accordion} open>
          <summary>Description</summary>
          <div className={styles.accordionBody}>
            <ReactMarkdown>{description}</ReactMarkdown>
          </div>
        </details>
      )}
      {(fabric || fit) && (
        <details className={styles.accordion}>
          <summary>Fabric and fit</summary>
          <div className={styles.accordionBody}>
            <dl>
              {fabric && (
                <>
                  <dt>Fabric</dt>
                  <dd>{fabric}</dd>
                </>
              )}
              {fit && (
                <>
                  <dt>Fit</dt>
                  <dd>{fit}</dd>
                </>
              )}
            </dl>
          </div>
        </details>
      )}
      {careInstructions && (
        <details className={styles.accordion}>
          <summary>Care instructions</summary>
          <div className={styles.accordionBody}>
            <ReactMarkdown>{careInstructions}</ReactMarkdown>
          </div>
        </details>
      )}
      <details className={styles.accordion}>
        <summary>Shipping and returns</summary>
        <div className={styles.accordionBody}>
          <p>
            Delivered across India in about {lo === hi ? lo : `${lo}–${hi}`} days. Check your pincode above for an estimate.
          </p>
          <p>
            Shipping is {formatINR(shipping.flatFee)}
            {shipping.freeAbove !== null ? `, and free on orders over ${formatINR(shipping.freeAbove)}` : ''}.
          </p>
          <p>Not the right fit? Unworn items with their tags can be returned. Full details will be on our returns page.</p>
        </div>
      </details>
    </div>
  );
}
