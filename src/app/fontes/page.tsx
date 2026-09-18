import {
  ADQUIRENTES_INVENTARIO,
  AGENDA,
  CICLO_VIDA,
  COLUNAS_ARQUIVOS,
  FONTES,
  SISTEMAS,
} from "@/lib/inventario";

export const metadata = {
  title: "Inventario de Fontes — MovingPay DataBridge",
};

export default function FontesPage() {
  return (
    <main className="pagina">
      <header className="topo">
        <div>
          <h1>EDI — Inventario de Fontes de Dados</h1>
          <p className="sub">
            Levantamento da Fase 0. Fatos extraidos do codigo do API_GATEWAY e do ecs-image-api-backoffice em
            17/09/2026.
          </p>
        </div>
      </header>

      <section className="resumo">
        <div>
          <strong>13</strong>
          <span>adquirentes com leitor de EDI</span>
        </div>
        <div>
          <strong>3</strong>
          <span>sistemas que tocam EDI</span>
        </div>
        <div>
          <strong>1</strong>
          <span>tabela central (arquivos)</span>
        </div>
        <div>
          <strong>1</strong>
          <span>catalogo: vinculos SFTP ativos</span>
        </div>
      </section>

      <section className="callout callout-info">
        <h2>Catalogo esperado</h2>
        <p>
          A <code>TaskVerificarEdi</code> declara o que deveria chegar: vinculos em{" "}
          <code>adquirentes_sftp</code> (ativos, com cliente), resolvidos para <code>EDI_*</code> via{" "}
          <code>acquirer_list</code> e overrides (PagBank, Global, Safra). A monitoria cruza isso com{" "}
          <code>arquivos</code> na janela de D-1. Nao dispara Slack.
        </p>
      </section>

      <section className="bloco">
        <h2 className="secao">Onde o EDI vive hoje</h2>
        <div className="tabela-wrap">
          <table className="tabela">
            <thead>
              <tr>
                <th>Sistema</th>
                <th>Stack</th>
                <th>Papel no fluxo de EDI</th>
              </tr>
            </thead>
            <tbody>
              {SISTEMAS.map((s) => (
                <tr key={s.sistema} data-tom={s.alerta ? "erro" : undefined}>
                  <td>
                    <strong>{s.sistema}</strong>
                  </td>
                  <td className="muted small">{s.stack}</td>
                  <td>{s.papel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="nota">
          O svc-api-conciliador esta documentado no Obsidian mas nao existe na organizacao movingpay do
          GitHub, entao nao foi possivel inspecionar seu codigo.
        </p>
      </section>

      <section className="bloco">
        <h2 className="secao">Adquirentes mapeados</h2>
        <p className="nota">
          O codigo cobre seis adquirentes a mais do que a documentacao do Obsidian registrava. Existe ainda um
          leitor para MercadoPago no diretorio LeitorEDI/, porem sem entrada no mapa de configuracao — ou esta
          inativo, ou e um ponto cego.
        </p>
        <div className="tabela-wrap">
          <table className="tabela">
            <thead>
              <tr>
                <th>Codigo</th>
                <th>Adquirente</th>
                <th>Referencia</th>
                <th>Diretorio base</th>
              </tr>
            </thead>
            <tbody>
              {ADQUIRENTES_INVENTARIO.map((a) => (
                <tr key={a.codigo}>
                  <td>
                    <code>{a.codigo}</code>
                  </td>
                  <td>
                    <strong>{a.nome}</strong>
                  </td>
                  <td>
                    <code>{a.referencia}</code>
                  </td>
                  <td>
                    <code className="muted">{a.diretorio}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="bloco">
        <h2 className="secao">A tabela arquivos — o ledger que ja existe</h2>
        <p className="nota">
          Vive no MySQL e e consultada tanto pelo gateway quanto pelo backoffice. E a fonte primaria que o
          DataBridge deve ler em modo somente leitura.
        </p>
        <div className="tabela-wrap">
          <table className="tabela">
            <thead>
              <tr>
                <th>Coluna</th>
                <th>Valores</th>
                <th>Por que importa na monitoria</th>
              </tr>
            </thead>
            <tbody>
              {COLUNAS_ARQUIVOS.map((c) => (
                <tr key={c.coluna}>
                  <td>
                    <code>{c.coluna}</code>
                  </td>
                  <td className="muted small">{c.valores}</td>
                  <td>{c.uso}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="callout callout-info">
        <h2>Consequencia para o modelo de dados</h2>
        <p>
          O ledger do DataBridge nao precisa ser criado do zero: ele pode espelhar <code>arquivos</code>{" "}
          acrescentando duas coisas que faltam — a linha <code>EXPECTED</code>, criada antes de qualquer
          arquivo existir, e a transicao <code>MISSING</code>, disparada quando a janela fecha sem chegada.
        </p>
      </section>

      <section className="bloco">
        <h2 className="secao">Ciclo de vida observado</h2>
        <p className="nota">
          Os tres campos se movem juntos. O campo processado e mais confiavel que situacao, porque situacao
          aceita texto livre e nem todo job o atualiza.
        </p>
        <div className="tabela-wrap">
          <table className="tabela">
            <thead>
              <tr>
                <th>situacao</th>
                <th>processado</th>
                <th>queue</th>
                <th>Significado</th>
              </tr>
            </thead>
            <tbody>
              {CICLO_VIDA.map((c) => (
                <tr key={c.situacao} data-tom={c.tom}>
                  <td>
                    <code>{c.situacao}</code>
                  </td>
                  <td className="centro">
                    <code>{c.processado}</code>
                  </td>
                  <td className="centro">
                    <code>{c.queue}</code>
                  </td>
                  <td>{c.significado}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="bloco">
        <h2 className="secao">Agenda de execucao</h2>
        <p className="nota">
          A varredura respeita o campo horario_inicial_processamento_edi de cada cliente na tabela acquirers —
          o unico dado com cara de SLA que existe hoje, e portanto a melhor semente para o catalogo de
          expectativas. Nas segundas-feiras a janela de busca recua tres dias em vez de um.
        </p>
        <div className="tabela-wrap">
          <table className="tabela">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Job</th>
                <th>O que faz</th>
              </tr>
            </thead>
            <tbody>
              {AGENDA.map((a) => (
                <tr key={`${a.quando}-${a.job}`}>
                  <td>
                    <strong>{a.quando}</strong>
                  </td>
                  <td>
                    <code>{a.job}</code>
                  </td>
                  <td>{a.oque}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card fontes-card">
        <header className="card-head">
          <h2>Onde cada fato foi encontrado</h2>
          <code>API_GATEWAY</code>
        </header>
        <ul className="fontes-lista">
          {FONTES.map((f) => (
            <li key={f.caminho}>
              <span>{f.fato}</span>
              <code>{f.caminho}</code>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
