/**
 * Clean 2D Hover Card wrapper (replaces 3D perspective tilt).
 */
function TiltCard3D({ children, className = '', onClick, ...props }) {
  return (
    <div
      className={`crl-tilt-card ${onClick ? 'is-clickable' : ''} ${className}`}
      onClick={onClick}
      {...props}
    >
      {children}
    </div>
  );
}

export default TiltCard3D;
