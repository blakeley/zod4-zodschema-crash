import { component$ } from "@qwik.dev/core";
import { Form, routeAction$, zod$, z } from "@qwik.dev/router";

export const useEcho = routeAction$(async (data) => ({ ok: true, data }), zod$({ msg: z.string() }));

export default component$(() => {
  const echo = useEcho();
  return (
    <Form action={echo}>
      <input name="msg" />
      <button type="submit">send</button>
      <p>STATUS {echo.status ?? "-"}</p>
    </Form>
  );
});
