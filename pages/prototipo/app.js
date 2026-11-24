// O protótipo virou a interface oficial: /app.
export function getServerSideProps() {
  return { redirect: { destination: "/app", permanent: false } };
}

export default function Redirecionando() {
  return null;
}
