import assert from "node:assert/strict";
import test from "node:test";
import { chatIdFor, hasDraft, recipientOptions } from "../utils/chat.mjs";

const chats = [
    { id: "old-id", username: "Ahmed", recipient: "One@example.org" },
    { id: "draft", username: "aisha", recipient: "aisha@example.org" },
];
const search = input => recipientOptions(chats, input, "Me@example.org");

test("a draft needs text or a file", () => {
    assert.equal(hasDraft(), false);
    assert.equal(hasDraft({ text: "  ", recipient: "friend@example.org" }), false);
    assert.equal(hasDraft({ text: " Hello " }), true);
    assert.equal(hasDraft({ text: "", file: { name: "report.pdf" } }), true);
});

test("search preserves the list order and finds names and emails regardless of case", () => {
    assert.deepEqual(search("").options, chats);
    assert.deepEqual(search(" AHm ").options, [chats[0]]);
    assert.deepEqual(search("@EXAMPLE").options, chats);
    assert.deepEqual(search(" one@EXAMPLE.ORG ").options, [chats[0]]);
    assert.deepEqual(search("aisha@example.org").options, [chats[1]]);
});

test("only a valid new address offers to start a chat", () => {
    assert.ok(search(" me@example.org ").error);
    for (const invalid of ["someone", "a@", "@", "a@@test.org", "a b@test.org", "a@example.", "a..b@test.org", "a()@test.org"]) {
        assert.ok(search(invalid).options.every(option => option.id));
    }
    assert.deepEqual(search(" New+Chat@Example.Org ").options, [{ recipient: "new+chat@example.org" }]);
});

test("both participants derive the same chat ID using the original format", async () => {
    const id = await chatIdFor("me@example.org", "friend@example.org");
    assert.equal(id, await chatIdFor("Friend@example.org", "Me@example.org"));
    assert.match(id, /^[a-f0-9]{64}$/);
});
