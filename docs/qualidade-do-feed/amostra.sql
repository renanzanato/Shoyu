-- Amostra estratificada do feed (editais com prazo de proposta no futuro).
-- Rodar com: docker exec -i shoyu-postgres-dev psql -U shoyu -d shoyu -At -F'|' < amostra.sql > amostra.txt
-- Depois: node verificar-amostra.mjs amostra.txt resultado.json
select setseed(0.42);
with aberto as (select * from editais where data_encerramento_proposta>=now()),
s as (
 (select 'pregao_prazo_longo' estrato, * from aberto where modalidade_id=6 and situacao_compra_id=1 and data_encerramento_proposta>now()+interval '180 days' order by random() limit 4)
 union all (select 'pregao_abertura_antiga', * from aberto where modalidade_id=6 and situacao_compra_id=1 and data_abertura_proposta<now()-interval '30 days' and data_encerramento_proposta<=now()+interval '180 days' order by random() limit 4)
 union all (select 'pregao_tipico', * from aberto where modalidade_id=6 and situacao_compra_id=1 and data_abertura_proposta>=now()-interval '30 days' order by random() limit 3)
 union all (select 'concorrencia', * from aberto where modalidade_id=4 and situacao_compra_id=1 order by random() limit 5)
 union all (select 'dispensa', * from aberto where modalidade_id=8 and situacao_compra_id=1 order by random() limit 4)
 union all (select 'credenciamento', * from aberto where modalidade_id=12 and situacao_compra_id=1 order by random() limit 3)
 union all (select 'situacao_nao_divulgada', * from aberto where situacao_compra_id in (2,3,4) and modalidade_id in (4,6,8) order by random() limit 7)
)
select estrato, numero_controle_pncp, orgao_cnpj, ano_compra, sequencial_compra, modalidade_nome, situacao_compra_nome, data_abertura_proposta, data_encerramento_proposta, data_atualizacao_global, atualizado_em, coalesce(link_sistema_origem,''), orgao_razao_social, unidade_uf_sigla from s;
