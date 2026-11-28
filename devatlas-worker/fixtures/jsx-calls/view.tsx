function formatName() { return 'name'; }
export function PlainView() { return formatName(); }
export function Card() { return <div>{formatName()}</div>; }
