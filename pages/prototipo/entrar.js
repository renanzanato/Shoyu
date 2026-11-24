// O protótipo virou a interface oficial: /entrar.
export function getServerSideProps() {
  return { redirect: { destination: "/entrar", permanent: false } };
}

export default function Redirecionando() {
  return null;
}
