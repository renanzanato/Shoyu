// O protótipo virou a Home oficial: /.
export function getServerSideProps() {
  return { redirect: { destination: "/", permanent: false } };
}

export default function Redirecionando() {
  return null;
}
