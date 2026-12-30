import { expect, it } from "vitest"
import { checkedChatAnswer, noteChatRequest, parseNoteChatAnswer } from "./noteChat"

const hint = { title: "Шаг", text: "Вспомни правило" }
const pin = { id: "p", subjectId: "s", title: "Спрос", order: 0, path: "p.md" }

it("повторяет запрос, если у одного из новых закрепов нет подсказки", async () => {
  let calls = 0
  const result = await checkedChatAnswer("Создай пины с подсказками", [pin], async (extra) => {
    expect(extra).not.toContain("Спрос")
    return JSON.stringify({
      kind: "pins",
      pins: [
        { title: "А", text: "А", hints: [hint] },
        { title: "Б", text: "Б", hints: ++calls === 1 ? [] : [hint] },
      ],
    })
  })
  expect(calls).toBe(2)
  expect(result).toMatchObject({ kind: "pins", pins: [{ hints: [hint] }, { hints: [hint] }] })
})

it("добавляет подсказку к существующему закрепу без создания копии", async () => {
  const action = { kind: "addHints", pins: [{ number: 1, hints: [hint] }] }
  const result = await checkedChatAnswer("Добавь подсказку к пину Спрос", [pin], async (extra) => {
    expect(extra).toContain("Спрос")
    return JSON.stringify(action)
  })
  expect(result).toEqual(action)
})

it("отклоняет чужой номер, повторы, пустой текст и ложное подтверждение после двух попыток", async () => {
  for (const answer of [
    { kind: "addHints", pins: [{ number: 2, hints: [hint] }] },
    { kind: "addHints", pins: [{ number: 1, hints: [hint] }] },
    { kind: "addHints", pins: [{ number: 1, hints: [{ ...hint, text: " " }] }] },
    { kind: "reply", text: "Готово" },
  ]) {
    let calls = 0
    await expect(
      checkedChatAnswer("Добавь подсказки", [{ ...pin, hints: [hint] }], async () => {
        calls++
        return JSON.stringify(answer)
      }),
    ).rejects.toThrow()
    expect(calls).toBe(2)
  }
})

it("передаёт блоки конспекта и выделение отдельно от истории и разрешает шуточные правки", () => {
  const request = noteChatRequest({ title: "Спрос", selection: "кривая", blocks: [{ id: 1, markdown: "# Спрос" }], complete: true }, [
    { role: "assistant", content: "Что заменить?" },
    { role: "user", content: "Цену на попу" },
  ])
  expect(request.messages.map(({ role }) => role)).toEqual(["system", "system", "assistant", "user"])
  expect(request.messages[0].content).toContain("Не отговаривай")
  expect(request.messages[0].content).toContain("действительно сделай замену")
  expect(request.messages[1].content).toContain('"id":1')
  expect(request.messages[1].content).toContain('"selection":"кривая"')
})

it("разбирает ответ, точечную замену, виджет и доску, но не исполняет неизвестные команды", () => {
  expect(parseNoteChatAnswer("Обычный ответ")).toEqual({ kind: "reply", text: "Обычный ответ" })
  expect(
    parseNoteChatAnswer('```json\n{"kind":"edit","edits":[{"op":"replace_text","target":"note","find":"цена","text":"попа"}]}\n```'),
  ).toMatchObject({ kind: "edit", edits: [{ text: "попа" }] })
  expect(parseNoteChatAnswer('{"kind":"widget","target":3,"instruction":"График"}')).toMatchObject({ kind: "widget", target: 3 })
  expect(parseNoteChatAnswer('{"kind":"board","target":"request","instruction":"Цикл сна"}')).toMatchObject({ kind: "board" })
  expect(
    parseNoteChatAnswer('{"kind":"pins","pins":[{"title":"SMART","fromBlock":2,"toBlock":4,"hints":[{"title":"Цель","text":"Кратко"}]}]}'),
  ).toMatchObject({ kind: "pins", pins: [{ title: "SMART", fromBlock: 2, toBlock: 4 }] })
  expect(() => parseNoteChatAnswer('{"kind":"edit","edits":[{"op":"delete_file","target":"/"}]}')).toThrow()
})
