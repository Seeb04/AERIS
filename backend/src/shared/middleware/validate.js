export function validate(schemas) {
  return (request, response, next) => {
    try {
      if (schemas.body) {
        request.body = schemas.body.parse(request.body);
      }
      if (schemas.query) {
        request.validatedQuery = schemas.query.parse(request.query);
      }
      if (schemas.params) {
        request.validatedParams = schemas.params.parse(request.params);
      }
      return next();
    } catch (error) {
      return next(error);
    }
  };
}
