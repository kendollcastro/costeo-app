export const translations = {
    en: {
        // Sidebar
        'nav.dashboard': 'Dashboard',
        'nav.inventory': 'Inventory',
        'nav.recipes': 'Recipes',
        'nav.profitability': 'Profitability',
        'nav.settings': 'Settings',
        'nav.admin': 'ADMINISTRATION',

        // Dashboard
        'dash.avgCost': 'Avg. Food Cost',
        'dash.inventory': 'Inventory Value',
        'dash.netMargin': 'Net Margin',
        'dash.activeRecipes': 'Active Recipes',

        // Settings
        'settings.title': 'Settings',
        'settings.general': 'General',
        'settings.system': 'System',
        'settings.language': 'Language',
        'settings.currency': 'Currency',
        'settings.save': 'Save Changes',
        'settings.saveSuccess': 'Settings saved successfully',
        'settings.saveFail': 'Failed to save settings',
        'settings.restaurantName': 'Restaurant Name',
        'settings.location': 'Location',
        'settings.chefName': 'Chef Name',

        // Inventory
        'inv.title': 'Ingredient Inventory',
        'inv.search': 'Search ingredients...',
        'inv.button.add': 'Add Ingredient',

        // Recipes
        'recipes.title': 'Recipes',
        'recipes.button.create': 'Create Recipe',

        // Profitability
        'prof.title': 'Profitability Analysis',
        'prof.button.export': 'Export Report',
        'prof.matrix.title': 'Menu Engineering Matrix',
        'prof.matrix.xAxis': 'Sales Volume',
        'prof.matrix.yAxis': 'Contribution Margin',
        'prof.matrix.pop': 'Popularity (Volume)',
        'prof.matrix.prof': 'Profitability (Margin)',
        'prof.scenario.title': 'Scenario Modeling',
        'prof.scenario.costIncrease': 'Global Cost Increase',
        'prof.scenario.costDesc': 'Simulates impact of rising ingredient prices.',
        'prof.scenario.priceIncrease': 'Menu Price Increase',
        'prof.scenario.priceDesc': 'Projected revenue growth.',
        'prof.impact.title': 'Projected Impact',
        'prof.impact.costs': 'Costs',
        'prof.impact.revenue': 'Revenue',
        'prof.table.title': 'Performance Breakdown',
        'prof.table.recipe': 'Recipe',
        'prof.table.volume': 'Volume',
        'prof.table.margin': 'Margin',
        'prof.table.category': 'Category',
        'prof.unnamed': 'Unnamed Recipe',

        // Dashboard Extra
        'dash.title.foodCostTrends': 'Food Cost Trends',

        // Recipe Detail
        'recipe.ai.import': 'Import AI',
        'recipe.ai.modalTitle': 'Import Recipe from Photo',
        'recipe.ai.modalDesc': 'Upload a handwritten or printed recipe.',
        'recipe.ai.uploadBtn': 'Select Image',
        'recipe.ai.analyzing': 'Analyzing image...',
        'recipe.ai.success': 'Recipe extracted successfully',
        'recipe.ai.error': 'Failed to extract recipe',
        'recipe.ai.modeImage': 'Image',
        'recipe.ai.modeText': 'Text',
        'recipe.ai.textPlaceholder': 'Paste your recipe text here (ingredients and instructions)...',
        'recipe.ai.previewAlt': 'Recipe preview',
        'recipe.placeholder.name': 'Recipe Name',
        'recipe.label.portions': 'Portions',
        'recipe.section.ingredientsYield': 'Ingredients & Yield',
        'recipe.button.addItem': 'Add Item',
        'recipe.button.removeItem': 'Remove item',
        'recipe.column.ingredient': 'Ingredient',
        'recipe.column.qty': 'Qty',
        'recipe.column.cost': 'Cost',
        'recipe.placeholder.selectIngredient': 'Select ingredient',
        'recipe.msg.noIngredients': 'No ingredients added yet',
        'recipe.totalCost': 'TOTAL FOOD COST',
        'recipe.sugPrice': 'SUG. SALE PRICE',
        'recipe.targetCost': 'Target Food Cost (%)',
        'recipe.button.save': 'Save & Update Inventory',

        // Ingredient Table
        'ing.col.name': 'Name',
        'ing.col.price': 'Price',
        'ing.col.yield': 'Yield %',
        'ing.col.realCost': 'Real Cost / Unit',
        'ing.col.waste': 'Waste Cost',
        'ing.col.actions': 'Actions',
        'ing.action.edit': 'Edit ingredient',
        'ing.action.delete': 'Delete ingredient',
        'ing.popconfirm.delete': 'Sure to delete?',
        'ing.empty': 'No ingredients found. Add one to start costing.',

        // Ingredient Modal
        'ing.modal.title.edit': 'Edit Ingredient',
        'ing.modal.title.new': 'New Ingredient',
        'ing.modal.name': 'Ingredient Name',
        'ing.modal.unit': 'Unit of Measurement',
        'ing.modal.price': 'Purchase Price',
        'ing.modal.yield': 'Yield Percentage (%)',
        'ing.modal.yieldHelp': 'How much of the product is usable? (100% means no waste)',
        'ing.modal.cancel': 'Cancel',
        'ing.modal.update': 'Update',
        'ing.modal.create': 'Create',
        'ing.modal.category': 'Category',
        'ing.placeholder.name': 'e.g., Lomo de Res',
        'ing.placeholder.category': 'Select category',
        'ing.placeholder.unit': 'Select unit',
        'ing.validation.name': 'Please enter the name',
        'ing.validation.category': 'Please select a category',
        'ing.validation.unit': 'Please select a unit',
        'ing.validation.price': 'Please enter the price',
        'ing.validation.yield': 'Please enter yield percentage',

        // Categories
        'cat.meats': 'Meats',
        'cat.seafood': 'Seafood',
        'cat.produce': 'Produce',
        'cat.groceries': 'Groceries',
        'cat.dairy': 'Dairy',
        'cat.other': 'Other',

        // Recipe List
        'recipe.col.name': 'Recipe Name',
        'recipe.col.target': 'Target FC %',
        'recipe.label.targetCost': 'Target Cost',
        'recipe.col.actions': 'Actions',
        'recipe.status.edit': 'Edit',
        'recipe.popconfirm.delete': 'Delete recipe?',

        // Messages
        'msg.ing.loadFail': 'Failed to load ingredients',
        'msg.ing.deleteSuccess': 'Ingredient deleted',
        'msg.ing.deleteFail': 'Failed to delete ingredient',
        'msg.ing.updateSuccess': 'Ingredient updated',
        'msg.ing.createSuccess': 'Ingredient created',
        'msg.op.fail': 'Operation failed',
        'msg.recipe.loadFail': 'Failed to load recipes',
        'msg.recipe.deleteSuccess': 'Recipe deleted',
        'msg.recipe.deleteFail': 'Failed to delete recipe',
        'msg.recipe.updateSuccess': 'Recipe updated',
        'msg.recipe.createSuccess': 'Recipe created',
        'msg.recipe.saveFail': 'Failed to save recipe',
        'msg.recipe.loadOneFail': 'Failed to load recipe',
        'msg.ing.saveFail': 'Failed to save ingredient',
        'msg.rule.noResult': 'No items found',

        // Technical Sheet
        'recipe.section.preparation': 'Preparation & Methods',
        'recipe.label.description': 'Description',
        'recipe.label.prepTime': 'Prep Time (min)',
        'recipe.label.cookTime': 'Cook Time (min)',
        'recipe.label.equipment': 'Required Equipment',
        'recipe.label.allergens': 'Allergens',
        'recipe.label.instructions': 'Preparation Steps',
        'recipe.placeholder.step': 'Describe this step...',
        'recipe.button.addStep': 'Add Step',
        'recipe.placeholder.equipment': 'e.g. Knife, Blender',
        'recipe.placeholder.allergens': 'e.g. Peanuts, Gluten',
        'recipe.button.print': 'Print Technical Sheet',
        'recipe.label.monthlySales': 'Monthly Sales',
        'recipe.label.margin': 'Margin:',
        'recipe.label.fc': 'FC:',
        'recipe.tip.targetCost': 'Adjust the Target Cost % to update the suggested price automatically. Keeping this below 30% is recommended for healthy margins.',
        'recipe.label.target': 'Target',

        // Production
        'prod.msg.fail': 'Failed to update stock',

        // Purchase
        'inv.purchase.modalTitle': 'Register Purchase / Restock',
        'inv.purchase.select': 'Select Ingredient',
        'msg.required': 'Required',
        'inv.purchase.qty': 'Quantity Purchased',
        'inv.purchase.price': 'Unit Price',
        'inv.purchase.add': 'Add to List',
        'inv.purchase.total': 'Total Purchase',
        'inv.purchase.save': 'Confirm Restock',
        'inv.purchase.success': 'Purchase registered successfully',

        // Stocktaking
        'stock.mode.title': 'Stocktaking Mode',
        'stock.progress': 'Progress',
        'stock.item.system': 'System Count',
        'stock.item.physical': 'Physical Count',
        'stock.item.diff': 'Difference',
        'stock.item.price': 'Unit Price',
        'stock.item.verified': 'Verified',
        'stock.placeholder.search': 'Search ingredient...',
        'stock.save': 'Save Inventory',
        'stock.cancel': 'Cancel',
        'stock.action.decrement': 'Decrease stock',
        'stock.action.increment': 'Increase stock',
        'stock.action.quantity': 'Physical stock quantity',

        // Global / Layout
        'nav.overview': 'Overview',
        'role.head_manager': 'Head Manager',

        // Dashboard Extra
        'dash.welcome': 'Welcome back, Chef.',
        'dash.active_menu': 'ACTIVE MENU',
        'dash.avg_margin': 'AVG MARGIN',
        'dash.updated_just_now': 'Updated just now',
        'dash.target': 'Target:',
        'dash.price_watch': 'Price Watch',
        'dash.live': 'LIVE',
        'dash.view_all': 'View All',
        'dash.top_performers': 'TOP PERFORMERS',
        'dash.cost_alert': 'Cost Alert:',
        'dash.significant_increase': 'Significant price increase detected in the last purchase. Please review related recipes.',
        'dash.review_impact': 'Review Impact',

        // Notifications
        'notif.title': 'Notifications',
        'notif.viewAll': 'View all notifications',
        'notif.feature.title': 'New Feature',
        'notif.feature.desc': 'Profitability analysis is now available!',
        'notif.ago': 'ago',

        // Accessibility labels
        'a11y.search': 'Search',
        'a11y.notifications': 'Notifications',
        'a11y.collapseMenu': 'Collapse menu',
        'a11y.expandMenu': 'Expand menu',


        // Recipes
        'recipes.active_items': 'active items',

        // Inventory
        'inventory.no_data': 'No data',

        // Profitability Matrix Categories
        'prof.star': 'Star',
        'prof.plowhorse': 'Plowhorse',
        'prof.puzzle': 'Puzzle',
        'prof.dog': 'Dog',

    },
    es: {
        // Sidebar
        'nav.dashboard': 'Tablero',
        'nav.inventory': 'Inventario',
        'nav.recipes': 'Recetas',
        'nav.profitability': 'Rentabilidad',
        'nav.settings': 'Ajustes',
        'nav.admin': 'ADMINISTRACIÓN',

        // Dashboard
        'dash.avgCost': 'Costo Promedio',
        'dash.inventory': 'Valor Inventario',
        'dash.netMargin': 'Margen Neto',
        'dash.activeRecipes': 'Recetas Activas',

        // Settings
        'settings.title': 'Ajustes',
        'settings.general': 'General',
        'settings.system': 'Sistema',
        'settings.language': 'Idioma',
        'settings.currency': 'Moneda',
        'settings.save': 'Guardar Cambios',
        'settings.saveSuccess': 'Ajustes guardados exitosamente',
        'settings.saveFail': 'Error al guardar los ajustes',
        'settings.restaurantName': 'Nombre Restaurante',
        'settings.location': 'Ubicación',
        'settings.chefName': 'Nombre del Chef',

        // Inventory
        'inv.title': 'Inventario de Ingredientes',
        'inv.search': 'Buscar ingredientes...',
        'inv.button.add': 'Agregar Ingrediente',
        'inventory.no_data': 'Sin datos',

        // Recipes
        'recipes.title': 'Recetas',
        'recipes.button.create': 'Crear Receta',

        // Profitability
        'prof.title': 'Análisis de Rentabilidad',
        'prof.button.export': 'Exportar Reporte',
        'prof.matrix.title': 'Matriz de Ingeniería de Menú',
        'prof.matrix.xAxis': 'Volumen de Ventas',
        'prof.matrix.yAxis': 'Margen de Contribución',
        'prof.matrix.pop': 'Popularidad (Volumen)',
        'prof.matrix.prof': 'Rentabilidad (Margen)',
        'prof.scenario.title': 'Modelado de Escenarios',
        'prof.scenario.costIncrease': 'Incremento Global de Costos',
        'prof.scenario.costDesc': 'Simula impacto en precios de ingredientes.',
        'prof.scenario.priceIncrease': 'Incremento Precio Menú',
        'prof.scenario.priceDesc': 'Crecimiento proyectado de ingresos.',
        'prof.impact.title': 'Impacto Proyectado',
        'prof.impact.costs': 'Costos',
        'prof.impact.revenue': 'Ingresos',
        'prof.table.title': 'Desglose de Rendimiento',
        'prof.table.recipe': 'Receta',
        'prof.table.volume': 'Volumen',
        'prof.table.margin': 'Margen',
        'prof.table.category': 'Categoría',
        'prof.unnamed': 'Receta sin nombre',

        // Dashboard Extra
        'dash.title.foodCostTrends': 'Tendencia Costo Alimentos',

        // Recipe Detail
        'recipe.placeholder.name': 'Nombre de la Receta',
        'recipe.label.portions': 'Porciones',
        'recipe.section.ingredientsYield': 'Ingredientes y Rendimiento',
        'recipe.button.addItem': 'Agregar Ítem',
        'recipe.button.removeItem': 'Eliminar ítem',
        'recipe.column.ingredient': 'Ingrediente',
        'recipe.column.qty': 'Cant',
        'recipe.column.cost': 'Costo',
        'recipe.placeholder.selectIngredient': 'Seleccionar ingrediente',
        'recipe.msg.noIngredients': 'Aún no hay ingredientes agregados',
        'recipe.totalCost': 'COSTO TOTAL ALIMENTOS',
        'recipe.sugPrice': 'PRECIO SUGERIDO',
        'recipe.targetCost': 'Costo Meta (%)',
        'recipe.button.save': 'Guardar y Actualizar',

        // Ingredient Table
        'ing.col.name': 'Nombre',
        'ing.col.price': 'Precio',
        'ing.col.yield': 'Rendimiento %',
        'ing.col.realCost': 'Costo Real / Unidad',
        'ing.col.waste': 'Costo Merma',
        'ing.col.actions': 'Acciones',
        'ing.action.edit': 'Editar ingrediente',
        'ing.action.delete': 'Eliminar ingrediente',
        'ing.popconfirm.delete': '¿Seguro que desea eliminar?',
        'ing.empty': 'No se encontraron ingredientes. Agregue uno para comenzar.',

        // Ingredient Modal
        'ing.modal.title.edit': 'Editar Ingrediente',
        'ing.modal.title.new': 'Nuevo Ingrediente',
        'ing.modal.name': 'Nombre del Ingrediente',
        'ing.modal.unit': 'Unidad de Medida',
        'ing.modal.price': 'Precio de Compra',
        'ing.modal.yield': 'Porcentaje de Rendimiento (%)',
        'ing.modal.yieldHelp': '¿Cuánto del producto es utilizable? (100% significa sin desperdicio)',
        'ing.modal.cancel': 'Cancelar',
        'ing.modal.update': 'Actualizar',
        'ing.modal.create': 'Crear',
        'ing.modal.category': 'Categoría',
        'ing.placeholder.name': 'p.ej., Lomo de Res',
        'ing.placeholder.category': 'Seleccionar categoría',
        'ing.placeholder.unit': 'Seleccionar unidad',
        'ing.validation.name': 'Ingrese el nombre',
        'ing.validation.category': 'Seleccione una categoría',
        'ing.validation.unit': 'Seleccione una unidad',
        'ing.validation.price': 'Ingrese el precio',
        'ing.validation.yield': 'Ingrese el porcentaje de rendimiento',

        // Categories
        'cat.meats': 'Carnes',
        'cat.seafood': 'Mariscos',
        'cat.produce': 'Vegetales y Frutas',
        'cat.groceries': 'Abarrotes',
        'cat.dairy': 'Lácteos',
        'cat.other': 'Otros',

        // Recipe List
        'recipe.col.name': 'Nombre Receta',
        'recipe.col.target': 'Costo Meta %',
        'recipe.label.targetCost': 'Costo Meta',
        'recipe.col.actions': 'Acciones',
        'recipe.status.edit': 'Editar',
        'recipe.popconfirm.delete': '¿Eliminar receta?',

        // Messages
        'msg.ing.loadFail': 'Error al cargar ingredientes',
        'msg.ing.deleteSuccess': 'Ingrediente eliminado',
        'msg.ing.deleteFail': 'Error al eliminar ingrediente',
        'msg.ing.updateSuccess': 'Ingrediente actualizado',
        'msg.ing.createSuccess': 'Ingrediente creado',
        'msg.op.fail': 'Operación fallida',
        'msg.recipe.loadFail': 'Error al cargar recetas',
        'msg.recipe.deleteSuccess': 'Receta eliminada',
        'msg.recipe.deleteFail': 'Error al eliminar receta',
        'msg.recipe.updateSuccess': 'Receta actualizada',
        'msg.recipe.createSuccess': 'Receta creada',
        'msg.recipe.saveFail': 'Error al guardar receta',
        'msg.recipe.loadOneFail': 'Error al cargar receta',
        'msg.ing.saveFail': 'Error al guardar ingrediente',
        'msg.rule.noResult': 'No se encontraron elementos',

        // Technical Sheet
        'recipe.section.preparation': 'Preparación y Métodos',
        'recipe.label.description': 'Descripción',
        'recipe.label.prepTime': 'Tiempo Prep (min)',
        'recipe.label.cookTime': 'Tiempo Cocción (min)',
        'recipe.label.equipment': 'Equipo Requerido',
        'recipe.label.allergens': 'Alérgenos',
        'recipe.label.instructions': 'Pasos de Preparación',
        'recipe.placeholder.step': 'Describa este paso...',
        'recipe.button.addStep': 'Agregar Paso',
        'recipe.placeholder.equipment': 'ej. Cuchillo, Licuadora',
        'recipe.placeholder.allergens': 'ej. Maní, Gluten',
        'recipe.button.print': 'Imprimir Ficha Técnica',
        'recipe.label.monthlySales': 'Ventas Mensuales',
        'recipe.label.margin': 'Margen:',
        'recipe.label.fc': 'CA:',
        'recipe.tip.targetCost': 'Ajuste el % Costo Meta para actualizar el precio sugerido automáticamente. Se recomienda mantenerlo debajo del 30% para márgenes saludables.',
        'recipe.label.target': 'Meta',

        // Production
        'prod.msg.fail': 'Error al actualizar stock',

        // Purchase
        'inv.purchase.modalTitle': 'Registrar Compra / Reabastecer',
        'inv.purchase.select': 'Seleccionar Ingrediente',
        'msg.required': 'Requerido',
        'inv.purchase.qty': 'Cantidad Comprada',
        'inv.purchase.price': 'Precio Unitario',
        'inv.purchase.add': 'Agregar a la Lista',
        'inv.purchase.total': 'Total Compra',
        'inv.purchase.save': 'Confirmar Compra',
        'inv.purchase.success': 'Compra registrada correctamente',

        // Stocktaking
        'stock.mode.title': 'Modo Inventario',
        'stock.progress': 'Progreso',
        'stock.item.system': 'Stock Sistema',
        'stock.item.physical': 'Conteo Físico',
        'stock.item.diff': 'Diferencia',
        'stock.item.price': 'Precio Unitario',
        'stock.item.verified': 'Verificado',
        'stock.placeholder.search': 'Buscar ingrediente...',
        'stock.save': 'Guardar Inventario',
        'stock.cancel': 'Cancelar',
        'stock.action.decrement': 'Disminuir stock',
        'stock.action.increment': 'Aumentar stock',
        'stock.action.quantity': 'Cantidad física en stock',

        // Global / Layout
        'nav.overview': 'Resumen',
        'role.head_manager': 'Gerente Principal',

        // Dashboard Extra
        'dash.welcome': 'Bienvenido de nuevo, Chef.',
        'dash.active_menu': 'MENÚ ACTIVO',
        'dash.avg_margin': 'MARGEN PROM.',
        'dash.updated_just_now': 'Actualizado ahora',
        'dash.target': 'Meta:',
        'dash.price_watch': 'Vigilancia de Precios',
        'dash.live': 'EN VIVO',
        'dash.view_all': 'Ver Todo',
        'dash.top_performers': 'MEJORES PLATILLOS',
        'dash.cost_alert': 'Alerta de Costo:',
        'dash.significant_increase': 'Aumento significativo de precio en la última compra. Revise recetas asociadas.',
        'dash.review_impact': 'Revisar Impacto',

        // Notifications
        'notif.title': 'Notificaciones',
        'notif.viewAll': 'Ver todas las notificaciones',
        'notif.feature.title': 'Nueva Funcionalidad',
        'notif.feature.desc': '¡El análisis de rentabilidad ya está disponible!',
        'notif.ago': 'atrás',

        // Accessibility labels
        'a11y.search': 'Buscar',
        'a11y.notifications': 'Notificaciones',
        'a11y.collapseMenu': 'Contraer menú',
        'a11y.expandMenu': 'Expandir menú',

        // Recipes
        'recipes.active_items': 'recetas activas',
        'recipe.ai.import': 'Importar IA',
        'recipe.ai.modalTitle': 'Importar Receta desde Foto',
        'recipe.ai.modalDesc': 'Sube una foto de una receta escrita a mano o impresa.',
        'recipe.ai.uploadBtn': 'Seleccionar Imagen',
        'recipe.ai.analyzing': 'Analizando imagen mágicamente...',
        'recipe.ai.success': 'Receta extraída exitosamente',
        'recipe.ai.error': 'No se pudo extraer la receta',
        'recipe.ai.modeImage': 'Imagen',
        'recipe.ai.modeText': 'Texto',
        'recipe.ai.textPlaceholder': 'Pegue el texto de la receta aquí (ingredientes e instrucciones)...',
        'recipe.ai.previewAlt': 'Vista previa de la receta',

        // Profitability Matrix Categories
        'prof.star': 'Estrella',
        'prof.plowhorse': 'Caballo de Batalla',
        'prof.puzzle': 'Incógnita',
        'prof.dog': 'Perro',

    }
};

export type Language = 'en' | 'es';
export type TranslationKey = keyof typeof translations.en;
