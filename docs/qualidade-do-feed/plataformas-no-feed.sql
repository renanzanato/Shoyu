-- Volume de editais abertos por plataforma (link_sistema_origem).
-- Mesma lógica de models/monitoramento.js (issue #5).
SELECT
  CASE
    WHEN link_sistema_origem IS NULL OR trim(link_sistema_origem) = ''
      THEN 'sem_link'
    WHEN link_sistema_origem ~* 'estaleiro\.serpro|compras\.gov|comprasnet'
      THEN 'compras_gov'
    WHEN link_sistema_origem ~* 'portaldecompraspublicas'
      THEN 'portal_de_compras_publicas'
    WHEN link_sistema_origem ~* 'bllcompras|bll\.org'
      THEN 'bll'
    WHEN link_sistema_origem ~* 'bnccompras|bnc\.org'
      THEN 'bnc'
    WHEN link_sistema_origem ~* 'licitardigital'
      THEN 'licitar_digital'
    WHEN link_sistema_origem ~* 'licitacoes-e2\.bb'
      THEN 'bb_licitacoes'
    WHEN link_sistema_origem ~* 'pregaobanrisul'
      THEN 'banrisul'
    ELSE 'outros'
  END AS plataforma,
  count(*)::int AS total
FROM editais
WHERE data_encerramento_proposta IS NULL
   OR data_encerramento_proposta >= now()
GROUP BY 1
ORDER BY total DESC;