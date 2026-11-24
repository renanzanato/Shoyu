// O protótipo virou a interface oficial: /cadastro.
export function getServerSideProps() {
  return { redirect: { destination: "/cadastro", permanent: false } };
}

export default function Redirecionando() {
  return null;
}
