import type { API, Server } from "stoat.js";

export interface OrderedCategory {
  id: string;
  title: string;
  channelIds: string[];
}

/**
 * VOF: whether a category holds the staff rooms: it is called "Staff", with or
 * without an emoji
 */
export const isStaffCategory = (category: { title: string }) =>
  /^\P{L}*staff\P{L}*$/iu.test(category.title);

/**
 * VOF: staff see the staff category ahead of all others. Everyone else never
 * sees that there is one: a room in it that they were let into (testers have
 * one) is listed with the uncategorised rooms.
 */
export function placeStaffCategory(
  categories: OrderedCategory[],
  viewerIsStaff: boolean,
): OrderedCategory[] {
  const staff = categories.find(isStaffCategory);
  if (!staff) return categories;

  const others = categories.filter((category) => category !== staff);
  if (viewerIsStaff) return [staff, ...others];

  return others.map((category) =>
    category.id === "default"
      ? {
          ...category,
          channelIds: [...staff.channelIds, ...category.channelIds],
        }
      : category,
  );
}

/**
 * VOF: who gets the staff section. Anyone who can move rooms is included, since
 * saving a new order needs the categories as they really are.
 */
export const seesStaffSection = (server: Server) =>
  server.orPermission("TimeoutMembers", "ManageChannel");

export function orderedCategories(
  categories: API.Category[] | undefined,
  knownChannelIds: string[],
): OrderedCategory[] {
  const known = new Set(knownChannelIds);
  const uncategorised = new Set(knownChannelIds);

  const ordered = (categories ?? [])
    .map((category) => {
      for (const id of category.channels) {
        uncategorised.delete(id);
      }

      return {
        id: category.id,
        title: category.title,
        channelIds: category.channels,
      };
    })
    .filter(
      (category) =>
        category.id !== "default" ||
        category.channelIds.some((id) => known.has(id)),
    );

  const uncategorisedIds = [...uncategorised];
  const defaultCategory = ordered.find((category) => category.id === "default");

  if (defaultCategory) {
    defaultCategory.channelIds = [
      ...defaultCategory.channelIds,
      ...uncategorisedIds,
    ];
  } else {
    ordered.unshift({
      id: "default",
      title: "Default",
      channelIds: uncategorisedIds,
    });
  }

  return ordered;
}

export function applyChannelOrdering(
  channelIds: string[],
  visibleIds: string[],
  reorderedIds: string[],
) {
  const newOrdering: string[] = [];
  const visible = new Set(visibleIds);
  const remaining = [...channelIds];

  for (const orderedId of reorderedIds) {
    const index = remaining.indexOf(orderedId);

    if (index === -1) {
      newOrdering.push(orderedId);
      continue;
    }

    const leading = remaining.splice(0, index);

    newOrdering.push(...leading.filter((id) => !visible.has(id)));

    // invariant: remaining[0] === orderedId
    newOrdering.push(remaining.shift()!);

    remaining.unshift(...leading.filter((id) => visible.has(id)));
  }

  return [...newOrdering, ...remaining.filter((id) => !visible.has(id))];
}
