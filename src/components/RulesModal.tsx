import React, { useState } from 'react';
import { X } from 'lucide-react';
import { GameMode } from '../game/types';

interface RulesModalProps {
  open: boolean;
  initialMode: GameMode;
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({
  open,
  initialMode,
  onClose,
}) => {
  const [tab, setTab] = useState<GameMode>(initialMode);

  React.useEffect(() => {
    setTab(initialMode);
  }, [initialMode, open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl border border-[#5c3c24] bg-[#1e140e] text-[#f3ead8] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#3f2919]">
          <h2 id="rules-modal-title" className="font-display text-2xl font-bold tracking-tight text-[#f7eedc]">
            Правила игры
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть правила"
            className="p-2 rounded-lg text-[#bfa98a] hover:text-[#f7eedc] hover:bg-[#2d1e15] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5b869]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 pt-4">
          <div className="inline-flex p-1 rounded-lg bg-[#140d09] border border-[#3a2617]">
            <button
              type="button"
              onClick={() => setTab('short')}
              className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === 'short'
                  ? 'bg-[#d4a359] text-[#1a1008]'
                  : 'text-[#c9b496] hover:text-[#f3ead8]'
              }`}
            >
              Короткие нарды
            </button>
            <button
              type="button"
              onClick={() => setTab('long')}
              className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === 'long'
                  ? 'bg-[#d4a359] text-[#1a1008]'
                  : 'text-[#c9b496] hover:text-[#f3ead8]'
              }`}
            >
              Длинные нарды
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 text-sm leading-relaxed text-[#dfd1bc]">
          {tab === 'short' ? (
            <>
              <div>
                <h3 className="text-base font-semibold text-[#f3ead8] mb-1.5">
                  Цель и направление движения
                </h3>
                <p>
                  У каждого игрока по 15 шашек. Белые двигаются от пункта 24 к пункту 1 (в свой Дом 1–6), а Чёрные двигаются навстречу — от пункта 1 к пункту 24 (в свой Дом 19–24). Победителем становится тот, кто первым выведет все 15 шашек за пределы доски.
                </p>
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#f3ead8] mb-1.5">
                  Выбивание (Блот) и Бар
                </h3>
                <p>
                  Пункт с двумя и более шашками соперника закрыт. Если на пункте стоит одна одинокая шашка соперника (блот), на неё можно встать и сбить её на центральный Бар. Пока у игрока есть шашки на Баре, он обязан сначала ввести их в игру в Доме соперника.
                </p>
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#f3ead8] mb-1.5">
                  Дубли и обязательность ходов
                </h3>
                <p>
                  При выпадении дубля игрок делает 4 хода вместо 2. Необходимо использовать оба кубика, если это возможно. Если можно сыграть только одним из двух кубиков — обязательно использовать большее значение.
                </p>
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#f3ead8] mb-1.5">
                  Выброс и типы побед
                </h3>
                <p>
                  Выброс шашек начинается, когда все 15 шашек собраны в Доме. Обычная победа (1 очко) — проигравший успел выбросить хотя бы 1 шашку; Марс (2 очка) — проигравший не выбросил ни одной шашки.
                </p>
              </div>
            </>
          ) : (
            <>
              <div>
                <h3 className="text-base font-semibold text-[#f3ead8] mb-1.5">
                  Начальная позиция и движение
                </h3>
                <p>
                  Все 15 шашек каждого игрока выставляются на крайний пункт («Голову»): у Белых — пункт 24, у Чёрных — пункт 12. Оба игрока двигаются в одном направлении — против часовой стрелки, проходя полный круг до своего Дома (1–6 для Белых, 13–18 для Чёрных).
                </p>
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#f3ead8] mb-1.5">
                  Запрет на выбивание
                </h3>
                <p>
                  В длинных нардах сбивать шашки соперника запрещено. Любой пункт, занятый хотя бы одной шашкой противника, считается полностью закрытым.
                </p>
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#f3ead8] mb-1.5">
                  Правило «Головы»
                </h3>
                <p>
                  За один ход с Головы можно снять только одну шашку. Исключение: на самом первом ходу игры при выпадении дублей 6-6, 4-4 или 3-3 разрешается снять с Головы две шашки.
                </p>
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#f3ead8] mb-1.5">
                  Запрет на сплошной блок из 6 шашек
                </h3>
                <p>
                  Нельзя выстраивать непрерывный ряд из 6 своих шашек подряд перед шашками противника, если впереди этого забора нет ни одной шашки соперника. Выброс начинается после заведения всех 15 шашек в свой Дом.
                </p>
              </div>
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t border-[#3f2919] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-[#d4a359] hover:bg-[#e1b46c] text-[#1a1008] font-semibold text-sm transition-colors whitespace-nowrap shrink-0"
          >
            Понятно
          </button>
        </div>
      </div>
    </div>
  );
};
