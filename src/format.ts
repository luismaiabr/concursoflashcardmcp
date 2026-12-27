export interface Card {
  id: string;
  deck_id: string;
  note_id: string;
  card_type: string;
  cloze_ord: number | null;
  reversed: boolean;
  front_html: string;
  back_html: string;
  front_text: string;
  back_text: string;
  tags: string[];
  state: string;
  due: string;
  reps: number;
  lapses: number;
  suspended: boolean;
  flagged: boolean;
  comment_count: number;
}

export interface Comment {
  id: string;
  card_id: string;
  author: string;
  body_html: string;
  body_text: string;
  pinned: boolean;
  created_at: string;
  updated_at: string;
}

const mediaIds = (...html: string[]) => [
  ...new Set([...html.join("").matchAll(/\/media\/([0-9a-f-]{36})/gi)].map((m) => m[1])),
];

/** Plain text by default so agents do not pay for markup they rarely need. */
export function compactCard(card: Card, includeHtml = false) {
  return {
    id: card.id,
    deck_id: card.deck_id,
    note_id: card.note_id,
    type: card.card_type,
    ...(card.cloze_ord ? { cloze_ord: card.cloze_ord } : {}),
    ...(card.reversed ? { reversed: true } : {}),
    front: card.front_text,
    back: card.back_text,
    ...(includeHtml ? { front_html: card.front_html, back_html: card.back_html } : {}),
    media_ids: mediaIds(card.front_html, card.back_html),
    tags: card.tags,
    state: card.state,
    due: card.due,
    reps: card.reps,
    lapses: card.lapses,
    suspended: card.suspended,
    flagged: card.flagged,
    comment_count: card.comment_count,
  };
}

export function compactComment(comment: Comment, includeHtml = false) {
  return {
    id: comment.id,
    card_id: comment.card_id,
    author: comment.author,
    pinned: comment.pinned,
    text: comment.body_text,
    ...(includeHtml ? { html: comment.body_html } : {}),
    media_ids: mediaIds(comment.body_html),
    updated_at: comment.updated_at,
  };
}
