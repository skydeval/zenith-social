/*
 * The marks in the gap before a column, showing the safe place to grab and
 * pan the deck: a soft pinch whose sides follow the columns' rounded
 * corners. Geometry in px, origin at the gap's centre on the columns' top
 * edge, y growing down; the bottom mark is the same flipped.
 *
 * The path is drawn STROKE px smaller than its final size, then stroked
 * with a round join in the same colour, which rounds every corner and
 * brings it back out to CLEAR px from the columns.
 */

/** The deck's gap and the columns' corner radius (styles.css: .deck gap, .column border-radius). */
export const GAP = 10
export const RADIUS = 12
/** Space kept between a mark and the columns. */
export const CLEAR = 2
/** The round stroke's width. */
export const STROKE = 4
/** How far the mark reaches down the gap. */
export const DEPTH = 15

const r = (n: number) => Math.round(n * 100) / 100

/**
 * The pinch between two columns, or (`edge`) between the menu and the
 * first column, where the left side is the menu's straight edge.
 */
export function pinchPath(edge = false, depth = DEPTH): string {
  const inset = CLEAR + STROKE / 2
  const rr = RADIUS + inset
  const cx = GAP / 2 + RADIUS /* the right column's corner centre is at (cx, RADIUS) */
  const x0 = cx - Math.sqrt(rr * rr - RADIUS * RADIUS) /* where the corner curve meets the top edge */
  const x1 = cx - rr /* where it meets y = RADIUS */
  const d = Math.max(depth, RADIUS + 2)
  const tip = 3 /* the tip's rounding, along each side */
  if (!edge) {
    const t = Math.min(1, tip / Math.max(1, d - RADIUS))
    const sx = x1 * t
    const sy = d - (d - RADIUS) * t
    return `M ${r(-x0)} 0 L ${r(x0)} 0 A ${r(rr)} ${r(rr)} 0 0 0 ${r(x1)} ${RADIUS} L ${r(sx)} ${r(sy)} Q 0 ${d} ${r(-sx)} ${r(sy)} L ${r(-x1)} ${RADIUS} A ${r(rr)} ${r(rr)} 0 0 0 ${r(-x0)} 0 Z`
  }
  /* The menu is flat: the left side runs straight down it, the right follows the column's corner. */
  const left = -GAP / 2 + inset
  return `M ${r(left)} 0 L ${r(x0)} 0 A ${r(rr)} ${r(rr)} 0 0 0 ${r(x1)} ${RADIUS} Q ${r((x1 + left) / 2)} ${d} ${r(left)} ${r(d - 1)} Z`
}
