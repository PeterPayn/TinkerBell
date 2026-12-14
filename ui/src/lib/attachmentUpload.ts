/** Bounded, ordered IPC upload. A failed transfer never reaches the metadata commit. */
export async function uploadAttachment<T>(
  send: <R>(name: string, args: object) => Promise<R>,
  id: number,
  file: File,
): Promise<T> {
  const token = await send<string>("attachment_upload_start", { id, name: file.name });
  try {
    for (let offset = 0; offset < file.size; offset += 256 * 1024) {
      const bytes = Array.from(new Uint8Array(await file.slice(offset, offset + 256 * 1024).arrayBuffer()));
      await send("attachment_upload_chunk", { token, offset, bytes });
    }
    return await send<T>("attachment_upload_finish", { token });
  } catch (e) {
    await send("attachment_upload_cancel", { token }).catch(() => {});
    throw e;
  }
}
