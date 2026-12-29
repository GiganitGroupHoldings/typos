import { expect, it } from "vitest"
import { noteChatRequest, parseNoteChatAnswer } from "./noteChat"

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
