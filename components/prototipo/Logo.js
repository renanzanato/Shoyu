export default function Logo({
  className = "",
  href = "/prototipo",
  claro = false,
  ...props
}) {
  const classes = ["logo-anim", claro && "claro", className]
    .filter(Boolean)
    .join(" ");

  return (
    <a className={classes} href={href} aria-label="Shoyu" {...props}>
      <span className="logo-cat" aria-hidden="true" />
      <img
        className="logo-nome"
        src={
          claro
            ? "/prototipo/assets/nome-claro.svg"
            : "/prototipo/assets/nome.svg"
        }
        alt=""
      />
    </a>
  );
}
