-- Demo cafes for local development. Loaded only into an empty catalog.
-- Prices are in sen (RM 1.00 = 100). Photos are hot-linked from Unsplash.
DO $$
DECLARE
  u TEXT := 'https://images.unsplash.com/photo-';
  q TEXT := '?w=900&q=75&auto=format&fit=crop';
  s BIGINT;
  c_hot BIGINT; c_cold BIGINT; c_food BIGINT; c_sweet BIGINT; c_more BIGINT;
BEGIN
  -- Ember & Oak Roasters ---------------------------------------------------
  INSERT INTO shops (slug, name, tagline, description, logo, cover, address, phone, hours, prep_time_min, rating)
  VALUES ('ember-oak-roasters', 'Ember & Oak Roasters', 'Specialty coffee, roasted in-house',
    'Small-batch roastery and espresso bar. We roast twice a week and pull every shot on a dual-boiler machine. Beans change with the season.',
    u || '1447933601403-0c6688de566e' || q, u || '1453614512568-c4024d13c247' || q,
    '12 Jalan Telawi 3, Bangsar, Kuala Lumpur', '+60 12-345 6789', 'Daily 8:00 AM - 10:00 PM', 10, 4.9)
  RETURNING id INTO s;
  INSERT INTO categories (shop_id, name, sort) VALUES (s, 'Espresso bar', 0) RETURNING id INTO c_hot;
  INSERT INTO categories (shop_id, name, sort) VALUES (s, 'Cold & iced', 1) RETURNING id INTO c_cold;
  INSERT INTO categories (shop_id, name, sort) VALUES (s, 'Beans to go', 2) RETURNING id INTO c_more;
  INSERT INTO products (shop_id, category_id, name, description, price, image, is_featured) VALUES
    (s, c_hot, 'Espresso', 'Double shot of our seasonal house blend. Notes of dark chocolate and cherry.', 800, u || '1510707577719-ae7c14805e3a' || q, FALSE),
    (s, c_hot, 'Cortado', 'Equal parts espresso and silky steamed milk, served in a glass.', 1100, u || '1559496417-e7f25cb247f3' || q, FALSE),
    (s, c_hot, 'Flat White', 'Ristretto shots with a thin layer of velvety microfoam.', 1300, u || '1485808191679-5f86510681a2' || q, TRUE),
    (s, c_hot, 'Cappuccino', 'Classic, with a thick cap of foam and a dusting of cocoa on request.', 1200, u || '1572442388796-11668a67e53d' || q, FALSE),
    (s, c_hot, 'Caffe Latte', 'Double espresso with steamed milk. Swap to oat milk in the note.', 1300, u || '1541167760496-1628856ab772' || q, FALSE),
    (s, c_hot, 'Americano', 'Espresso lengthened with hot water. Clean and bright.', 1000, u || '1514432324607-a09d9b4aefdd' || q, FALSE),
    (s, c_hot, 'V60 Pour Over', 'Single origin, brewed by hand. Ask the barista for this week''s bean.', 1600, u || '1442512595331-e89e73853f31' || q, FALSE),
    (s, c_cold, 'Cold Brew', 'Steeped for 18 hours. Smooth, low acid, served over ice.', 1400, u || '1517959105821-eaf2591984ca' || q, TRUE),
    (s, c_cold, 'Iced Latte', 'Double espresso over ice and fresh milk.', 1400, u || '1461023058943-07fcbe16d735' || q, TRUE),
    (s, c_cold, 'Iced Matcha Latte', 'Ceremonial-grade Uji matcha whisked to order.', 1500, u || '1536256263959-770b48d82b0a' || q, FALSE),
    (s, c_more, 'Cold Brew Bottle 500ml', 'Take-home bottle. Keeps for five days in the fridge.', 2800, u || '1525803377221-4f6ccdaa5133' || q, FALSE),
    (s, c_more, 'House Blend Beans 250g', 'Whole beans, roasted this week. Tell us your brewer to have them ground.', 4500, u || '1447933601403-0c6688de566e' || q, FALSE);

  -- Kopi Lane ---------------------------------------------------------------
  INSERT INTO shops (slug, name, tagline, description, logo, cover, address, phone, hours, prep_time_min, rating)
  VALUES ('kopi-lane', 'Kopi Lane', 'Modern kopitiam, old-school flavours',
    'Charcoal-roasted kopi, hand-pulled drinks and toast done the way grandma did. Quick, cheerful and easy on the wallet.',
    u || '1494314671902-399b18174975' || q, u || '1493857671505-72967e2e2760' || q,
    '88 Jalan Petaling, Kuala Lumpur', '+60 11-2233 4455', 'Daily 7:00 AM - 6:00 PM', 8, 4.7)
  RETURNING id INTO s;
  INSERT INTO categories (shop_id, name, sort) VALUES (s, 'Kopi & teh', 0) RETURNING id INTO c_hot;
  INSERT INTO categories (shop_id, name, sort) VALUES (s, 'Iced', 1) RETURNING id INTO c_cold;
  INSERT INTO categories (shop_id, name, sort) VALUES (s, 'Toast & bites', 2) RETURNING id INTO c_food;
  INSERT INTO products (shop_id, category_id, name, description, price, image, is_featured) VALUES
    (s, c_hot, 'Kopi O', 'Black charcoal-roasted kopi with a little sugar.', 350, u || '1497515114629-f71d768fd07c' || q, FALSE),
    (s, c_hot, 'Kopi Susu', 'Kopi with condensed milk. Thick, sweet, classic.', 450, u || '1495474472287-4d71bcdd2085' || q, TRUE),
    (s, c_hot, 'Hot Chocolate', 'Rich cocoa with steamed milk.', 650, u || '1542990253-0d0f5be5f0ed' || q, FALSE),
    (s, c_cold, 'Kopi Ais', 'Iced kopi susu, shaken until frothy.', 550, u || '1517701604599-bb29b565090c' || q, TRUE),
    (s, c_cold, 'Iced Lemon Tea', 'Fresh lemon, black tea, lots of ice.', 500, u || '1556679343-c7306c1976bc' || q, FALSE),
    (s, c_food, 'Sunny Egg Sourdough', 'Toasted sourdough, butter and a runny fried egg.', 900, u || '1525351484163-7529414344d8' || q, FALSE),
    (s, c_food, 'Choc Chip Cookies (3 pcs)', 'Baked in the morning, chewy in the middle.', 750, u || '1499636136210-6f4ee915583e' || q, FALSE);

  -- Sunday Brunch Club -----------------------------------------------------
  INSERT INTO shops (slug, name, tagline, description, logo, cover, address, phone, hours, prep_time_min, rating)
  VALUES ('sunday-brunch-club', 'Sunday Brunch Club', 'All-day brunch and good coffee',
    'Pancakes, toasts and bowls served all day, every day. Bright room, big tables, no rush.',
    u || '1506084868230-bb9d95c24759' || q, u || '1504754524776-8f4f37790ca0' || q,
    '3 Jalan SS 15/4, Subang Jaya, Selangor', '+60 16-778 9900', 'Tue-Sun 9:00 AM - 5:00 PM', 20, 4.8)
  RETURNING id INTO s;
  INSERT INTO categories (shop_id, name, sort) VALUES (s, 'Brunch plates', 0) RETURNING id INTO c_food;
  INSERT INTO categories (shop_id, name, sort) VALUES (s, 'Sweet things', 1) RETURNING id INTO c_sweet;
  INSERT INTO categories (shop_id, name, sort) VALUES (s, 'Drinks', 2) RETURNING id INTO c_hot;
  INSERT INTO products (shop_id, category_id, name, description, price, image, is_featured) VALUES
    (s, c_food, 'Smashed Avocado Toast', 'Sourdough, smashed avocado, soft egg, chilli flakes.', 2400, u || '1541519227354-08fa5d50c44d' || q, TRUE),
    (s, c_food, 'Brioche French Toast', 'Thick-cut brioche, blueberries, banana and maple.', 2600, u || '1484723091739-30a097e8f929' || q, TRUE),
    (s, c_sweet, 'Blueberry Pancakes', 'Three fluffy pancakes, fresh blueberries, whipped butter.', 2200, u || '1506084868230-bb9d95c24759' || q, FALSE),
    (s, c_sweet, 'Banana Caramel Pancakes', 'Caramelised banana and salted caramel sauce.', 2300, u || '1528207776546-365bb710ee93' || q, FALSE),
    (s, c_sweet, 'Berry Yogurt Parfait', 'Greek yogurt, house granola and berries.', 1600, u || '1488477181946-6428a0291777' || q, FALSE),
    (s, c_hot, 'Caramel Latte', 'Latte with house-made salted caramel.', 1500, u || '1534778101976-62847782c213' || q, FALSE),
    (s, c_hot, 'Matcha Latte', 'Hot matcha with steamed milk and a touch of honey.', 1500, u || '1515823064-d6e0c04616a7' || q, FALSE);

  -- Little Crumb Bakery ----------------------------------------------------
  INSERT INTO shops (slug, name, tagline, description, logo, cover, address, phone, hours, prep_time_min, rating)
  VALUES ('little-crumb-bakery', 'Little Crumb Bakery', 'Fresh bakes, every morning',
    'Laminated pastries, layer cakes and cookies baked on site from 5 AM. Pairs well with a latte.',
    u || '1555507036-ab1f4038808a' || q, u || '1521017432531-fbd92d768814' || q,
    '21 Lorong Kurau, Bangsar, Kuala Lumpur', '+60 17-454 1212', 'Mon-Sat 7:30 AM - 7:00 PM', 12, 4.8)
  RETURNING id INTO s;
  INSERT INTO categories (shop_id, name, sort) VALUES (s, 'Pastries', 0) RETURNING id INTO c_food;
  INSERT INTO categories (shop_id, name, sort) VALUES (s, 'Cakes', 1) RETURNING id INTO c_sweet;
  INSERT INTO categories (shop_id, name, sort) VALUES (s, 'Coffee', 2) RETURNING id INTO c_hot;
  INSERT INTO products (shop_id, category_id, name, description, price, image, is_featured) VALUES
    (s, c_food, 'Butter Croissant', '81 layers of French butter. Crisp outside, honeycomb inside.', 900, u || '1555507036-ab1f4038808a' || q, TRUE),
    (s, c_food, 'Almond Croissant', 'Twice-baked with almond frangipane and toasted flakes.', 1200, u || '1530610476181-d83430b64dcd' || q, FALSE),
    (s, c_food, 'Glazed Donuts (2 pcs)', 'Brioche donuts with sprinkles and chocolate glaze.', 1000, u || '1551024601-bec78aea704b' || q, FALSE),
    (s, c_food, 'Cookie Box (6 pcs)', 'Mixed choc chip, double chocolate and oat cookies.', 2200, u || '1558961363-fa8fdf82db35' || q, FALSE),
    (s, c_sweet, 'Chocolate Fudge Cake', 'Dark chocolate sponge, fudge frosting. Per slice.', 1600, u || '1578985545062-69928b1d9587' || q, TRUE),
    (s, c_sweet, 'Strawberry Shortcake', 'Vanilla sponge, fresh cream and strawberries. Per slice.', 1500, u || '1565958011703-44f9829ba187' || q, FALSE),
    (s, c_hot, 'Latte', 'Made with our neighbours'' house blend.', 1200, u || '1517487881594-2787fef5ebf7' || q, FALSE),
    (s, c_hot, 'Cappuccino', 'Foamy and strong, made for dunking croissants.', 1200, u || '1534778101976-62847782c213' || q, FALSE);
END $$;
