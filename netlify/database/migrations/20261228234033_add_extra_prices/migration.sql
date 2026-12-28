-- Preise für Extra-Zutaten laut Betreiber. Legt nur Zusatzpreise an: Produkte, Produktpreise und die
-- bestehenden Zusatzpreise von Pizza (0,50 € / 1,00 €), Familienpizza und Nudelgerichten bleiben unverändert.
INSERT INTO "menu_extras" ("category_id", "size_id", "label", "per_item", "cents", "position")
SELECT c."id", NULL, e."label", true, e."cents", e."position"
FROM (VALUES
  ('Pizza Calzone', 'Extra Zutaten', 100, 1),
  ('Pizza Calzone', 'Extra Zutaten: Fleisch', 200, 2),
  ('Rollos', 'Extra Zutaten', 100, 1),
  ('Rollos', 'Extra Zutaten: Fleisch', 200, 2),
  ('Kebab', 'Extra Zutaten', 50, 1),
  ('Italia Grill-Spezialitäten', 'Extra Zutaten', 100, 1),
  ('Schnitzel', 'Extra Zutaten', 100, 1),
  ('Baguettes', 'Extra Zutaten', 100, 1),
  ('Nudelgerichte', 'Extra Zutaten', 100, 2),
  ('XL-Burger', 'Extra Zutaten', 100, 1),
  ('Italia Spezial', 'Extra Zutaten', 100, 1),
  ('Salate', 'Extra Zutaten', 100, 1),
  ('Beilagen', 'Extra Zutaten', 100, 1),
  ('Für den kleinen Hunger', 'Extra Zutaten', 100, 1)
) AS e("category", "label", "cents", "position")
JOIN "menu_categories" c ON c."name" = e."category"
WHERE NOT EXISTS (SELECT 1 FROM "menu_extras" x WHERE x."category_id" = c."id" AND x."label" = e."label")
ORDER BY c."position", e."position";
