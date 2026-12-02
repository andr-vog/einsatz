/**
 * Ein `DataTransfer` für Tests: jsdom kennt keinen. Nur, was Ziehen und
 * Ablegen hier braucht.
 */
export function dataTransfer() {
  const data = new Map<string, string>();
  return {
    dropEffect: "none",
    effectAllowed: "all",
    get types() {
      return [...data.keys()];
    },
    setData: (type: string, value: string) => void data.set(type, value),
    getData: (type: string) => data.get(type) ?? "",
  };
}
