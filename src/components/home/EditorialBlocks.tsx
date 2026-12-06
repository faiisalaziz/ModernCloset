import Image from 'next/image';
import Link from 'next/link';
import { ProductImage } from '@/components/shop/ProductImage';
import styles from './home.module.css';

export type EditorialBlock = { key: string; title: string; text: string | null; href: string; image: { url: string; alt: string } | null };

/**
 * Stacked editorial blocks: large photo + heading + underlined "Shop now". They alternate between one wide block
 * (photo and text side by side) and a pair of blocks next to each other (two or three blocks simply share one
 * row); on phones everything is one column.
 */
export function EditorialBlocks({ blocks }: { blocks: EditorialBlock[] }) {
  if (!blocks.length) return null;
  // Up to three blocks share one row. More: [wide], [pair], [wide], [pair]…
  const groups: EditorialBlock[][] = [];
  if (blocks.length >= 2 && blocks.length <= 3) groups.push(blocks);
  else
    for (let i = 0; i < blocks.length; ) {
      const wide = groups.length % 2 === 0;
      groups.push(blocks.slice(i, i + (wide ? 1 : 2)));
      i += wide ? 1 : 2;
    }

  return (
    <section className={styles.editorial} aria-label="Shop by category">
      {groups.map((g, gi) =>
        g.length === 1 ? (
          <Block key={g[0]!.key} block={g[0]!} wide flip={gi % 4 === 2} />
        ) : (
          <div key={g.map((b) => b.key).join('+')} className={styles.pair} data-count={g.length}>
            {g.map((b) => (
              <Block key={b.key} block={b} />
            ))}
          </div>
        ),
      )}
    </section>
  );
}

function Block({ block, wide = false, flip = false }: { block: EditorialBlock; wide?: boolean; flip?: boolean }) {
  const external = !block.href.startsWith('/');
  const media = block.image ? (
    block.image.url.startsWith('/') && !block.image.url.startsWith('//') ? (
      <Image src={block.image.url} alt={block.image.alt} width={800} height={1000} sizes={wide ? '(max-width: 760px) 100vw, 50vw' : '(max-width: 760px) 100vw, 50vw'} />
    ) : (
      <ProductImage src={block.image.url} alt={block.image.alt} sizes="(max-width: 760px) 100vw, 50vw" />
    )
  ) : (
    <span className={styles.blockEmpty} aria-hidden="true">
      MC.
    </span>
  );
  const linkProps = external ? { href: block.href, rel: 'noopener noreferrer' } : null;
  return (
    <article className={`${styles.block} ${wide ? styles.blockWide : ''} ${flip ? styles.blockFlip : ''}`}>
      {linkProps ? (
        <a {...linkProps} className={styles.blockMedia} tabIndex={-1} aria-hidden="true">
          {media}
        </a>
      ) : (
        <Link href={block.href} className={styles.blockMedia} tabIndex={-1} aria-hidden="true">
          {media}
        </Link>
      )}
      <div className={styles.blockText}>
        <h2 className={styles.blockTitle}>{block.title}</h2>
        {block.text && <p className={styles.blockLede}>{block.text}</p>}
        {linkProps ? (
          <a {...linkProps} className="text-link">
            Shop now<span className="visually-hidden">: {block.title}</span>
          </a>
        ) : (
          <Link href={block.href} className="text-link">
            Shop now<span className="visually-hidden">: {block.title}</span>
          </Link>
        )}
      </div>
    </article>
  );
}
