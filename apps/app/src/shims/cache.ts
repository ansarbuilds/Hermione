import { refreshData } from "../data";

// Next.js re-renders server pages after revalidatePath. Here the data lives in
// the tab, so reload it and let React re-render.
export function revalidatePath(_path?: string, _type?: string) {
  void refreshData();
}
