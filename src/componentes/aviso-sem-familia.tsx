import { BotaoSair } from "./botao-sair";
import { aviso } from "./estilos";

/** Para quem entrou, mas não é de família nenhuma (foi removido, por exemplo). */
export function AvisoSemFamilia() {
  return (
    <div className={`${aviso} flex flex-col gap-3`}>
      <p className="font-medium">Acesso só por convite</p>
      <p>
        Você entrou, mas essa conta ainda não faz parte de uma família. Peça ao admin da família
        para convidar o seu e-mail e entre de novo.
      </p>
      <div>
        <BotaoSair />
      </div>
    </div>
  );
}
