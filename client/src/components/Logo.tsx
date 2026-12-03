import logoUrl from '../../../resources/brand/logo.png';

export default function Logo({ height = 32 }: { height?: number }) {
  return (
    <span className="logo">
      <img className="logo-mark" src={logoUrl} alt="" style={{ height }} />
      <span className="logo-wordmark">Vector</span>
    </span>
  );
}
